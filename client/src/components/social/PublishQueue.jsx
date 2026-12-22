import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { generation } from "../../cache/client";
import { PublishContext } from "./publishContext";
import { saveDraft, removeDraft, readDrafts } from "./draftStore";
import { publishPhoto } from "./publishPhoto";
import "../../styles/publish.css";

export default function PublishQueue({ owner, children }) {
    const [jobs, setJobs] = useState([]);
    const [toast, setToast] = useState(null);
    const active = useRef(new Map());
    const mounted = useRef(false);

    useEffect(() => {
        mounted.current = true;
        let stopped = false;
        const requests = active.current;
        readDrafts(owner).then(rows => {
            if (stopped) return;
            setJobs(current => [...current, ...rows.filter(row => !current.some(j => j.id === row.id))
                .map(row => ({ ...row, error: "Unfinished " + row.kind + " saved on this device." }))]);
        }).catch(() => {});
        return () => {
            stopped = true;
            mounted.current = false;
            for (const request of requests.values()) request.abort();
            requests.clear();
        };
    }, [owner]);

    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(null), 2800);
        return () => clearTimeout(timer);
    }, [toast]);

    const start = useCallback(async job => {
        if (active.current.has(job.id)) return;
        const controller = new AbortController();
        const epoch = generation();
        active.current.set(job.id, controller);
        const current = () => mounted.current && active.current.get(job.id) === controller && generation() === epoch;
        const update = patch => {
            if (current()) setJobs(list => list.map(j => j.id === job.id ? { ...j, ...patch } : j));
        };
        update({ error: "", progress: 10 });
        const timeout = setTimeout(() => controller.abort(), 90000);
        try {
            await publishPhoto(job.kind, job.draft, job.fields, null, controller.signal, async progress => {
                if (!current()) throw new Error("Session changed.");
                update({ progress });
                await saveDraft(job);
            });
            await removeDraft(job.id);
            if (current()) {
                setJobs(list => list.filter(j => j.id !== job.id));
                setToast({ message: job.kind === "story" ? "Story shared" : "Post published" });
            }
        } catch (err) {
            if (current()) {
                if (err.status === 409 && /publish window expired/i.test(err.message)) {
                    // The server checked for an existing publish first.
                    job.draft = { photo: job.draft.photo };
                    await saveDraft(job).catch(() => {});
                }
                update({ draft: job.draft, error: err.status ? err.message :
                    "Couldn’t confirm your " + job.kind + ". Draft saved." });
            }
        } finally {
            clearTimeout(timeout);
            if (active.current.get(job.id) === controller) active.current.delete(job.id);
        }
    }, []);

    const enqueue = useCallback(async (kind, fields, photo) => {
        const id = crypto.randomUUID();
        const job = { id, owner, kind, fields, created: Date.now(), draft: { photo, key: kind === "post" ? id : undefined } };
        try { await saveDraft(job); }
        catch { throw new Error("Couldn’t save the draft. Allow site storage or free up space and retry."); }
        if (!mounted.current) return;
        setJobs(list => [...list, job]);
        void start(job);
    }, [owner, start]);

    async function discard(job) {
        if (active.current.has(job.id)) return;
        try {
            await removeDraft(job.id);
            setJobs(list => list.filter(row => row.id !== job.id));
        } catch { setToast({ message: "Couldn’t remove the draft. Try again." }); }
    }

    const failed = jobs.find(job => job.error);
    const running = jobs.filter(job => !job.error);
    return <PublishContext.Provider value={enqueue}>
        {children}
        {running.length > 0 && <progress className="publish-progress" aria-label="Sharing photos"
            value={running.reduce((n, job) => n + (job.progress || 5), 0)} max={100 * running.length}/>}
        {failed ? <div className="publish-toast" role="alert">
            <span>{failed.error}</span>
            <button type="button" onClick={() => start(failed)}>Retry</button>
            <button type="button" aria-label="Discard saved draft" onClick={() => discard(failed)}><X size={18}/></button>
        </div> : toast && <div role="status" className="publish-toast">{toast.message}</div>}
    </PublishContext.Provider>;
}
