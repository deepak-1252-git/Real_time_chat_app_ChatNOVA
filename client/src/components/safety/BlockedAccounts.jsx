import { useEffect, useRef, useState } from "react";
import socket from "../../socket";
import ProfileSafety from "./ProfileSafety";
import { publishSafetyChange, safetyRequest } from "./safetyApi";

export default function BlockedAccounts() {
    const [open, setOpen] = useState(false);
    const [users, setUsers] = useState([]);
    const [next, setNext] = useState(null);
    const [loading, setLoading] = useState(false);
    const [pending, setPending] = useState("");
    const [error, setError] = useState("");
    const version = useRef(0);

    async function load(cursor = null) {
        const current = ++version.current;
        setLoading(true); setError("");
        try {
            const page = await safetyRequest("blocks" + (cursor ? "?after=" + cursor : ""));
            if (current !== version.current) return;
            setUsers(previous => cursor ? [...previous, ...page.users] : page.users);
            setNext(page.next);
        } catch (err) { if (current === version.current) setError(err.message); }
        finally { if (current === version.current) setLoading(false); }
    }
    useEffect(() => {
        if (!open) return;
        const refresh = () => load();
        refresh();
        socket.on("safetyChanged", refresh);
        socket.on("connect", refresh);
        return () => { version.current++; socket.off("safetyChanged", refresh); socket.off("connect", refresh); };
    }, [open]);
    async function unblock(user) {
        setPending(user.userId); setError("");
        try {
            await safetyRequest("blocks/" + user.userId, "DELETE");
            publishSafetyChange();
            await load();
        } catch (err) { setError(err.message); }
        finally { setPending(""); }
    }
    return <section className="blocked-accounts">
        <button className="settings-password-open" type="button" aria-expanded={open}
            onClick={() => setOpen(!open)}>Blocked accounts</button>
        {open && <div>
            {users.map(user => <div key={user.userId} className="blocked-row">
                <div><strong>{user.username}</strong><button type="button" disabled={!!pending}
                    aria-label={"Unblock " + user.username} onClick={() => unblock(user)}>Unblock</button></div>
                <ProfileSafety user={user} reportOnly />
            </div>)}
            {loading ? <p role="status">Loading…</p> : !error && !users.length && <p>No blocked accounts.</p>}
            {error && <p role="alert">{error} <button onClick={() => load()}>Reload list</button></p>}
            {next && <button type="button" disabled={loading} onClick={() => load(next)}>Load more</button>}
        </div>}
    </section>;
}
