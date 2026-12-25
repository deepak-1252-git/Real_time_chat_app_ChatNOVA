import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMobileBack } from "../../hooks/useMobileBack";
import { reactions } from "./messageActions";
import { quoteText, stickerIds } from "./interactions";

export function Sticker({ id }) {
    return stickerIds.includes(id) ? <img className="nova-sticker" loading="lazy" decoding="async"
        width="112" height="112" src={"/stickers/" + id + ".webp"} alt={id + " sticker"} /> : "Sticker";
}

export function Quote({ row, onJump, unavailable }) {
    return <button type="button" disabled={unavailable} className="chat-quote" onClick={onJump}>
        <strong>{unavailable ? "Original unavailable" : row?.author || "Reply"}</strong>
        {!unavailable && <span dir="auto">{quoteText(row)}</span>}
    </button>;
}

export function ReactionPill({ current, onPick, disabled, story = false }) {
    return <div className="nova-reactions" role="group" aria-label={story ? "Story reactions" : "Reactions"}>
        {reactions.map(emoji => <button key={emoji} type="button" aria-pressed={current === emoji}
            disabled={disabled} onClick={() => onPick(emoji)} aria-label={story ? emoji : "React " + emoji}>{emoji}</button>)}
    </div>;
}

export function MessageTools({ anchor, dismiss, children }) {
    const ref = useRef(null);
    useMobileBack(true, dismiss);
    useLayoutEffect(() => {
        const el = ref.current;
        const area = anchor.getBoundingClientRect();
        const win = window.visualViewport;
        const height = win?.height || innerHeight;
        const top = win?.offsetTop || 0;
        const y = area.top - el.offsetHeight - 6;
        el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, (area.left + area.right - el.offsetWidth) / 2)) + "px";
        el.style.top = Math.max(top + 6, Math.min(top + height - el.offsetHeight - 6,
            y < top + 6 ? area.bottom + 6 : y)) + "px";
        el.querySelector("button")?.focus({ preventScroll: true });
        const close = e => { if (!el.contains(e.target)) dismiss(); };
        const escape = e => {
            if (e.key === "Escape") { e.preventDefault(); dismiss(); }
            if (e.key === "Tab") {
                const buttons = el.querySelectorAll("button");
                if (e.target === buttons[e.shiftKey ? 0 : buttons.length - 1]) dismiss();
            }
        };
        document.addEventListener("pointerdown", close, true);
        document.addEventListener("keydown", escape);
        document.addEventListener("scroll", close, true);
        window.addEventListener("resize", dismiss);
        return () => {
            document.removeEventListener("pointerdown", close, true);
            document.removeEventListener("keydown", escape);
            document.removeEventListener("scroll", close, true);
            window.removeEventListener("resize", dismiss);
        };
    }, [anchor, dismiss]);
    return createPortal(<aside ref={ref} role="dialog" className="nova-tools" aria-label="Message actions">
        {children}</aside>, document.body);
}
