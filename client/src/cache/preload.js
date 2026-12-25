// Work belongs to a mounted list. Drop requests that have not started when
// its selection changes. A running query is shared by any active viewer.
export function preloader(limit) {
    let running = 0;
    const pending = new Map(), active = new Set();
    function pump() {
        while (running < limit && pending.size) {
            const [key, job] = pending.entries().next().value;
            pending.delete(key);
            if (active.has(key)) continue;
            active.add(key);
            running++;
            Promise.resolve().then(job.run).catch(() => {
                // Speculative reads are best effort. Open screens own their errors.
            }).finally(() => {
                running--;
                active.delete(key);
                pump();
            });
        }
    }
    return (key, run, priority = false) => {
        if (active.has(key)) return () => {};
        let job = pending.get(key);
        if (!job) {
            job = { run, users: 0 };
            pending.set(key, job);
        }
        job.users++;
        if (priority) {
            const rest = [...pending];
            pending.clear();
            pending.set(key, job);
            for (const entry of rest) pending.set(...entry);
        }
        pump();
        return () => {
            if (--job.users === 0 && pending.get(key) === job) pending.delete(key);
        };
    };
}

export const storiesAround = (ids, index) => [index, index + 1, index + 2, index - 1]
    .filter(i => i >= 0 && i < ids.length).map(i => ids[i]);
