import { cache, discard, phoneCache } from "./client.js";

export const groupInboxKey = ["groups", "inbox"];

// An initial fetch cannot be cancelled by invalidateQueries. Queue one follow-up
// per in-flight query so a socket hint cannot be lost behind an older snapshot.
const waiting = new WeakSet();
function sync(queryKey) {
    for (const query of cache.getQueryCache().findAll({ queryKey })) {
        if (waiting.has(query)) continue;
        const update = () => {
            waiting.delete(query);
            if (cache.getQueryCache().get(query.queryHash) === query) {
                return cache.invalidateQueries({ queryKey: query.queryKey, exact: true }, { cancelRefetch: false });
            }
        };
        if (query.state.fetchStatus === "fetching" && query.promise) {
            waiting.add(query);
            query.promise.then(update, update);
        } else update();
    }
}

export function syncGroupInbox() {
    sync(groupInboxKey);
}

export function syncGroupMessages(id) {
    // A remote removal may have arrived while this group was closed.
    // Keep the durable copy only after a fresh authorized read.
    phoneCache?.forgetHistory("group", id);
    sync(["group", id]);
}

// Socket hints carry only IDs. Batch bursts and get fresh, authorized summaries.
// Preserve cursor boundaries when a quiet group outside the loaded pages becomes active.
export function mergeSummaries(data, ids, updates) {
    const changed = new Set(ids);
    const pages = data.pages.map((page, index) => ({
        ...page, groups: [...(index ? [] : updates), ...page.groups.filter(row => !changed.has(row.id))]
    }));
    return { ...data, pages };
}

export function watchGroupSummaries(load) {
    const pending = new Set();
    const controller = new AbortController();
    let timer, busy = false;
    async function flush() {
        timer = null;
        const ids = Array.from(pending).slice(0, 20);
        ids.forEach(id => pending.delete(id));
        busy = true;
        try {
            const snapshot = cache.getQueryData(groupInboxKey);
            if (!snapshot || cache.isFetching({ queryKey: groupInboxKey }) ||
                !cache.getQueryCache().find({ queryKey: groupInboxKey, type: "active" })) {
                pending.clear();
                syncGroupInbox();
                return;
            }
            const page = await load({ ids, signal: controller.signal });
            if (controller.signal.aborted) return;
            // A permission reset, pagination or reconnect must win over a late response.
            if (cache.getQueryData(groupInboxKey) !== snapshot || cache.isFetching({ queryKey: groupInboxKey })) {
                syncGroupInbox();
                return;
            }
            cache.setQueryData(groupInboxKey, mergeSummaries(snapshot, ids, page.groups));
        } catch {
            if (!controller.signal.aborted) syncGroupInbox();
        } finally {
            busy = false;
            if (pending.size && !controller.signal.aborted) timer = setTimeout(flush, 60);
        }
    }
    return {
        hint(id) {
            if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) return;
            pending.add(id);
            if (!busy && !timer) timer = setTimeout(flush, 60);
        },
        stop() { controller.abort(); clearTimeout(timer); pending.clear(); }
    };
}

export function resetGroups(id) {
    phoneCache?.forgetHistory("group", typeof id === "string" ? id : null);
    if (typeof id !== "string") {
        discard({ queryKey: ["media", "group"] });
        discard({ queryKey: ["group"] });
        discard({ queryKey: ["groups"] });
        return;
    }
    discard({ queryKey: ["media", "group", id] });
    discard({ queryKey: ["groups", "roster", id] });
    discard({ queryKey: ["group", id] });
    discard({ queryKey: ["groups", "detail", id] });
    discard({ queryKey: groupInboxKey });
    discard({ queryKey: ["groups", "manage"] });
}
