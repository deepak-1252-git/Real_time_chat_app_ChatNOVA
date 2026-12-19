import { useRef, useState } from "react";
import { Check, Copy, Search, Send, Share2, X } from "lucide-react";
import { postPath } from "../../auth/postLinks";
import { generation } from "../../cache/client";
import { recordMessage } from "../../cache/chat";
import useConnections from "../../hooks/useConnections";
import Avatar from "../globalcomp/Avatar";
import Modal from "../media/Modal";
import { postsApi } from "./postsApi";

function ChatRecipients({ id }) {
    const { connections, error, loading, refresh } = useConnections();
    const [search, setSearch] = useState("");
    const [sending, setSending] = useState("");
    const [sent, setSent] = useState(new Set());
    const [status, setStatus] = useState("");
    const keys = useRef(new Map());
    const busy = useRef(false);
    const query = search.trim().toLocaleLowerCase();
    const matches = connections.filter(person => person.username.toLocaleLowerCase().includes(query));
    const [limit, setLimit] = useState(20);

    async function send({ userId, username }) {
        if (busy.current || sent.has(userId)) return;
        busy.current = true;
        setSending(userId);
        setStatus("");
        const session = generation();
        try {
            // Keep the same key per recipient if the server's reply is lost.
            if (!keys.current.has(userId)) keys.current.set(userId, Date.now() + "." + crypto.randomUUID());
            const response = await postsApi(id + "/share", {
                method: "POST", signal: AbortSignal.timeout(12000),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ receiverId: userId, clientMessageId: keys.current.get(userId) })
            });
            const { message } = await response.json();
            if (generation() !== session) return;
            recordMessage(message, false);
            setSent(previous => new Set(previous).add(userId));
            setStatus("Sent to " + username + ".");
        } catch (err) {
            setStatus(err.status ? err.message : "Send not confirmed. Retry here or check the chat.");
            if (err.status === 404) refresh();
        } finally {
            busy.current = false;
            setSending("");
        }
    }
    return <section className="post-recipients" aria-label="Send in chat">
        <h3>Send in chat</h3>
        {loading ? <p role="status">Loading connections…</p> :
            error ? <p role="alert">Could not load connections. <button type="button" onClick={refresh}>Retry</button></p> :
            !connections.length ? <p>No connections yet. You can still copy the post link.</p> :
            <>
                <label className="post-recipient-search"><Search size={17} aria-hidden="true"/>
                    <input type="search" value={search} aria-label="Find a connection" placeholder="Find a connection"
                        onChange={event => { setSearch(event.target.value); setLimit(20); }} />
                </label>
                {status && <p role="status">{status}</p>}
                {!matches.length && <p>No matching connections.</p>}
                <ul>{matches.slice(0, limit).map(person => {
                    const done = sent.has(person.userId);
                    return <li key={person.userId}>
                        <Avatar name={person.username} size={38} src={person.profilePicture} />
                        <strong dir="auto">{person.username}</strong>
                        <button type="button" disabled={done || Boolean(sending)}
                            aria-label={(done ? "Sent to " : "Send to ") + person.username}
                            onClick={() => send(person)}>
                            {done ? <Check size={15}/> : <Send size={15}/>}
                            {done ? "Sent" : sending === person.userId ? "Sending…" : "Send"}
                        </button>
                    </li>;
                })}</ul>
                {matches.length > limit && <button type="button" onClick={() => setLimit(n => n + 20)}>Show more</button>}
            </>}
    </section>;
}

export default function PostLinkActions({ id, onClose }) {
    const url = new URL(postPath(id), location.origin).href;
    const shareData = { title: "ChatNOVA post", url };
    const native = typeof navigator.share === "function" &&
        (typeof navigator.canShare !== "function" || navigator.canShare(shareData));
    const [status, setStatus] = useState("");
    const [manual, setManual] = useState(false);
    const input = useRef(null);

    async function copy() {
        try {
            await navigator.clipboard.writeText(url);
            setManual(false);
            setStatus("Post link copied.");
        } catch {
            setManual(true);
            setStatus("Select and copy the link below.");
            requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
        }
    }
    async function share() {
        setStatus("");
        try {
            await navigator.share(shareData);
        } catch (err) {
            if (err.name !== "AbortError") setStatus("Could not open sharing. Try copying the link.");
        }
    }
    return <Modal className="post-sheet post-share-sheet" label="Share post" onDismiss={onClose}>
        <header><h2>Share post</h2>
            <button type="button" aria-label="Close sharing" onClick={onClose}><X size={20}/></button>
        </header>
        <div className="post-sheet-body">
            <div className="post-share-methods">
                <button type="button" onClick={copy} aria-label="Copy post link"><Copy size={19}/> Copy link</button>
                {native &&
                    <button type="button" onClick={share}><Share2 size={19}/> Share via…</button>}
            </div>
            {status && <p role="status">{status}</p>}
            {manual && <input className="post-url" ref={input} value={url} readOnly aria-label="Post link" onFocus={e => e.target.select()} />}
            <ChatRecipients id={id}/>
        </div>
    </Modal>;
}
