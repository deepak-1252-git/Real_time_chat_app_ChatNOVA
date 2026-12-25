import { useEffect, useRef, useState } from "react";
import { mentionAt, insertMention } from "./mentions";
import { postsApi } from "./postsApi";

export default function CommentEditor({ path, busy, draft, setDraft, hint }) {
    const input = useRef(null);
    const [part, setPart] = useState(null);
    const [results, setResults] = useState(null);
    const [active, setActive] = useState(0);
    const query = part?.query;
    const names = !busy && part && results?.query === query ? results.usernames : [];
    useEffect(() => {
        if (query === undefined || busy) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const url = path + "/mention-suggestions?" + new URLSearchParams({ q: query });
                const response = await postsApi(url, { signal: controller.signal });
                const { usernames } = await response.json();
                if (!controller.signal.aborted) setResults({ query, usernames });
            } catch { if (!controller.signal.aborted) setResults(null); }
        }, 150);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [query, path, busy]);
    function scan(event) {
        const el = event.currentTarget;
        const token = el.selectionStart === el.selectionEnd ? mentionAt(el.value, el.selectionStart) : null;
        setPart(token);
        setActive(0);
        setResults(old => old?.query === token?.query ? old : null);
    }
    function pick(username) {
        const next = insertMention(draft, part, username);
        if (next.text.length > 500) return;
        setDraft(next.text);
        setPart(null);
        requestAnimationFrame(() => {
            input.current?.focus();
            input.current?.setSelectionRange(next.caret, next.caret);
        });
    }
    function keys(e) {
        if (!names.length || e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && !e.shiftKey) pick(names[active]);
        else if (e.key === "ArrowDown" || e.key === "ArrowUp")
            setActive(i => (i + (e.key === "ArrowDown" ? 1 : -1) + names.length) % names.length);
        else if (e.key === "Escape") setPart(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
    }
    return <>
        {!!names.length && <div className="mention-results" role="listbox" aria-label="Mention suggestions" id={hint + "-names"}>
            {names.map((username, i) => <button key={username} id={hint + "-" + i} role="option" type="button"
                aria-selected={i === active} tabIndex={-1} onMouseDown={e => e.preventDefault()}
                onClick={() => pick(username)}>@{username}</button>)}
        </div>}
        <textarea ref={input} aria-label="Write a comment" placeholder="Add a comment…" aria-describedby={hint}
            aria-autocomplete="list" aria-controls={names.length ? hint + "-names" : undefined}
            aria-activedescendant={names.length ? hint + "-" + active : undefined}
            rows={1} maxLength={500} value={draft} disabled={busy} onKeyDown={keys} onSelect={scan}
            onChange={event => { setDraft(event.target.value); scan(event); }}/>
    </>;
}
