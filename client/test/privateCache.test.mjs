import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { groupInboxKey, mergeSummaries, resetGroups, syncGroupMessages, watchGroupSummaries } from "../src/cache/groups.js";
import { QueryObserver } from "@tanstack/react-query";
import { cache, clearSessionCache, forgetPeer, generation, removeContent, revokeSocial, trimMedia, updatePost } from "../src/cache/client.js";
import { expireChats, markRead, mergePage, reactToMessage, receipts, recordMessage } from "../src/cache/chat.js";

afterEach(clearSessionCache);
const item = (id, offset = 0) => ({ _id: id, senderId: "A", receiverId: "me", createdAt: new Date(Date.now() + offset).toISOString() });
const seed = peer => cache.setQueryData(["thread", peer], { messages: [], sync: "one", cursor: "older" });
const get = (...key) => cache.getQueryData(key);

test("one request per cold key, warm mounts reuse data, pages stay isolated", async () => {
    let requests = 0;
    const load = before => cache.fetchQuery({ queryKey: ["comments", "P", before],
        queryFn: async () => { requests++; return { before }; } });
    await Promise.all([load(""), load("")]);
    assert.equal((await load("")).before, "");
    assert.equal(requests, 1);
    assert.equal((await load("next")).before, "next");
    assert.equal(requests, 2);
});

test("background refresh retains the last page during a slow network and on failure", async () => {
    const key = ["feed", "", ""];
    cache.setQueryData(key, { items: ["cached"] });
    let fail;
    const pending = cache.fetchQuery({ queryKey: key, staleTime: 0,
        queryFn: () => new Promise((_, reject) => { fail = reject; }) });
    assert.deepEqual(get(...key).items, ["cached"]);
    fail(new Error("offline"));
    await assert.rejects(pending);
    assert.deepEqual(get(...key).items, ["cached"]);
});

test("delta preserves older pages and in-flight arrivals while incorporating missed edits", () => {
    const old = item("a", -100), latest = item("b", -50), added = item("c");
    const start = { messages: [old, latest], cursor: "keep", sync: "one" };
    const current = { ...start, messages: [old, latest, added] };
    const result = mergePage(start, current, { delta: true, messages: [{ ...latest, isRead: true }], sync: "two" });
    assert.deepEqual(result.messages.map(m => m._id), ["a", "b", "c"]);
    assert.ok(result.messages[1].isRead);
    assert.equal(result.cursor, "keep");
    assert.equal(result.sync, "two");
    const older = mergePage(result, result, { messages: [item("before", -1000)], nextCursor: null }, true);
    assert.equal(older.sync, "two");
    assert.equal(older.cursor, null);
    const reset = mergePage(start, current, { messages: [latest], nextCursor: "new" });
    assert.deepEqual(reset.messages.map(m => m._id), ["b", "c"]);
    assert.equal(reset.cursor, "new");
});

test("socket duplicates, receipts and reactions affect only the correct peer", () => {
    seed("A"); seed("B");
    cache.setQueryData(["inbox"], { lastMessages: {}, unreadCounts: {} });
    const m = item("1", -100);
    recordMessage(m, true, "B"); recordMessage(m, true, "B");
    assert.equal(get("inbox").unreadCounts.A, 1);
    reactToMessage({ messageId: "1", reactions: ["ok"] });
    assert.deepEqual(get("thread", "A").messages[0].reactions, ["ok"]);
    assert.equal(get("thread", "B").messages.length, 0);
    markRead("A");
    assert.equal(get("inbox").unreadCounts.A, 0);
    recordMessage({ ...item("2"), receiverId: "A", senderId: "me" }, false);
    receipts("A", ["2"]); receipts("A");
    assert.ok(get("thread", "A").messages[1].isDelivered);
    assert.ok(get("thread", "A").messages[1].isRead);
    assert.ok(!get("thread", "A").messages[0].isRead);
    expireChats(Date.now() + 86400001);
    assert.deepEqual(get("thread", "A").messages, []);
    assert.deepEqual(get("inbox").lastMessages, {});
});

test("connection loss clears thread, preview and attachment while retaining other peers", () => {
    seed("A"); seed("B");
    cache.setQueryData(["inbox"], { unreadCounts: { A: 2 }, lastMessages: { A: item("1") } });
    cache.setQueryData(["media", "chat", "A", "1"], new Blob(["test"]));
    forgetPeer("A");
    assert.equal(get("thread", "A"), undefined);
    assert.equal(get("media", "chat", "A", "1"), undefined);
    assert.deepEqual(get("inbox").unreadCounts, {});
    assert.deepEqual(get("inbox").lastMessages, {});
    assert.ok(get("thread", "B"));
});

test("post mutation reaches all lists and deletion evicts the linked photo and comments", () => {
    for (const area of ["feed", "saved", "posts"]) cache.setQueryData([area], { items: [{ _id: "P" }] });
    cache.setQueryData(["post", "P"], { post: { _id: "P" } });
    cache.setQueryData(["media", "post", "P"], new Blob(["bytes"]));
    cache.setQueryData(["comments", "P", ""], { items: [] });
    updatePost("P", { saved: true });
    assert.ok(get("feed").items[0].saved && get("post", "P").post.saved);
    removeContent("post", "P");
    assert.equal(cache.getQueryCache().getAll().length, 0);
});

test("access loss clears the visible result before its replacement request finishes", () => {
    const queryKey = ["intro", "A"];
    cache.setQueryData(queryKey, { intro: "secret" });
    const observer = new QueryObserver(cache, { queryKey, queryFn: () => new Promise(() => {}) });
    const unsubscribe = observer.subscribe(() => {});
    try {
        assert.equal(observer.getCurrentResult().data.intro, "secret");
        revokeSocial();
        assert.equal(observer.getCurrentResult().data, undefined);
    } finally { unsubscribe(); }
});

test("logout clears every area and a late response cannot refill the new account", async () => {
    const old = generation();
    seed("A");
    let resolve;
    const promise = cache.fetchQuery({ queryKey: ["stories", ""], queryFn: () => new Promise(done => { resolve = done; }) });
    clearSessionCache();
    assert.notEqual(generation(), old);
    resolve({ rows: ["old"] });
    await assert.rejects(promise);
    assert.equal(cache.getQueryCache().getAll().length, 0);
});

test("inactive media has a size budget", () => {
    for (let n = 0; n < 4; n++) cache.setQueryData(["media", "post", n], { size: 9 * 1024 * 1024 }, { updatedAt: n + 1 });
    trimMedia();
    assert.equal(cache.getQueryCache().getAll().length, 2);
    assert.ok(get("media", "post", 3));
});

test("a block revokes profile details, public post lists and photos together", () => {
    cache.setQueryData(["profile", "A"], { intro: "Example", relation: "connected" });
    cache.setQueryData(["posts", "A", ""], { items: [{ _id: "picture" }] });
    cache.setQueryData(["media", "post", "picture"], { size: 123 });
    cache.setQueryData(["intro", "me"], { intro: "Mine" });
    revokeSocial();
    assert.equal(get("profile", "A"), undefined);
    assert.equal(get("posts", "A", ""), undefined);
    assert.equal(get("media", "post", "picture"), undefined);
    assert.equal(get("intro", "me").intro, "Mine");
});

test("login preserves only valid profile IDs and known destinations", async () => {
    const { postLoginPath, profilePath, groupPath } = await import("../src/auth/postLinks.js");
    const id = "abcdef0123456789abcdef01";
    assert.equal(profilePath(id.toUpperCase()), "/chat?user=" + id);
    assert.equal(postLoginPath("/chat", false, "?next=spam&user=" + id), "/login?user=" + id);
    assert.equal(postLoginPath("/chat", true, "?user=" + id), "/login?reason=session-ended&user=" + id);
    assert.equal(postLoginPath("/chat", false, "?user=..%2Fexternal"), "/login");
    assert.equal(profilePath("//external.example"), null);
    assert.equal(groupPath(id.toUpperCase()), "/chat?group=" + id);
    assert.equal(postLoginPath("/chat", false, "?group=" + id), "/login?group=" + id);
    assert.equal(postLoginPath("/chat", false, "?group=..%2Fexternal"), "/login");
    assert.equal(groupPath("//external.example"), null);
    assert.equal(postLoginPath("/posts/" + id, false, "?user=" + id), "/login?post=" + id);
});

test("targeted inbox updates preserve paging, remove revoked rows and avoid duplicates", () => {
    const data = { pages: [{ groups: [{ id: "A" }, { id: "B" }], next: "cursor" },
        { groups: [{ id: "C", unread: 2 }], next: null }], pageParams: ["", "cursor"] };
    const updated = mergeSummaries(data, ["B", "C", "D"], [{ id: "D", unread: 1 }, { id: "C", unread: 0 }]);
    assert.deepEqual(updated.pages.flatMap(p => p.groups), [{ id: "D", unread: 1 }, { id: "C", unread: 0 }, { id: "A" }]);
    assert.equal(updated.pages[0].next, "cursor");
    assert.deepEqual(updated.pageParams, data.pageParams);
});

test("a group history event during first load schedules one fresh read for that group", async () => {
    const key = ["group", "A", "seat", ""];
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    let calls = 0;
    cache.setQueryData(["group", "B", "other", ""], { messages: [] });
    const observer = new QueryObserver(cache, { queryKey: key, queryFn: () => ++calls === 1 ? delayed : "current" });
    const stop = observer.subscribe(() => {});
    try {
        syncGroupMessages("A");
        syncGroupMessages("A");
        release("stale");
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(get(...key), "current");
        assert.equal(calls, 2);
        assert.equal(cache.getQueryState(["group", "B", "other", ""]).isInvalidated, false);
    } finally { stop(); }
});

test("membership revocation wins over a delayed preview update and erases the old seat", async () => {
    const id = "a".repeat(24);
    const empty = { pages: [{ groups: [] }], pageParams: [""] };
    cache.setQueryData(groupInboxKey, { pages: [{ groups: [{ id }] }], pageParams: [""] });
    cache.setQueryData(["group", id, "old", ""], { messages: ["private"] });
    cache.setQueryData(["groups", "detail", id], { seatId: "old" });
    const observer = new QueryObserver(cache, { queryKey: groupInboxKey, queryFn: () => empty });
    const stop = observer.subscribe(() => {});
    const started = Promise.withResolvers();
    const response = Promise.withResolvers();
    const events = watchGroupSummaries(({ ids }) => { started.resolve(ids); return response.promise; });
    try {
        events.hint(id);
        events.hint(id);
        assert.deepEqual(await started.promise, [id]);
        resetGroups(id);
        response.resolve({ groups: [{ id, last: "private" }] });
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(get(...groupInboxKey), empty);
        assert.equal(get("group", id, "old", ""), undefined);
        assert.equal(get("groups", "detail", id), undefined);
    } finally { events.stop(); stop(); }
});

test("media preflight accepts a 25 MP PNG and rejects malformed or oversized headers before decoding", async () => {
    const { checkDimensions } = await import("../src/components/media/photoLimits.js");
    const header = new DataView(new ArrayBuffer(24));
    header.setUint32(0, 0x89504e47);
    header.setUint32(4, 0x0d0a1a0a);
    header.setUint32(12, 0x49484452);
    header.setUint32(16, 5000);
    header.setUint32(20, 5000);
    checkDimensions(header.buffer);
    header.setUint32(20, 5001);
    assert.throws(() => checkDimensions(header.buffer), /25 megapixels/);
    assert.throws(() => checkDimensions(new Uint8Array([255, 216, 255, 255]).buffer), /valid JPEG/);
    const jpeg = new Uint8Array([255,216,255,224,0,4,0,0,255,194,0,8,8,19,136,19,136,0]);
    checkDimensions(jpeg.buffer);
    jpeg[16]++;
    assert.throws(() => checkDimensions(jpeg.buffer), /25 megapixels/);
});
