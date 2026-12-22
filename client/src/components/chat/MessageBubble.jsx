import { useRef, useEffect } from "react";
import { ArrowUpRight, CheckCircle2, Circle, Image } from "lucide-react";
import { sharedPostPath } from "../../auth/postLinks";
import { ChatAttachment } from "./ChatPhoto";
import { summary } from "./messageActions";
import { UploadBubble } from "./UploadBubble";

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export default function MessageBubble({ message, isMine, currentUserId, actions, thread }) {
    const press = useRef(null);
    const held = useRef(false);
    const id = message._id || message.id;
    function cancel() {
        clearTimeout(press.current?.timer);
        press.current = null;
    }
    useEffect(() => cancel, []);
    if (message.upload) return <UploadBubble item={message.upload}/>;
    const selected = actions.selection.includes(id);
    function menu(el) {
        cancel();
        if (held.current) return;
        held.current = true;
        actions.show(message, el);
    }
    function start(e) {
        if (e.target.closest("dialog")) return;
        cancel();
        held.current = false;
        if (!e.isPrimary || e.button !== 0 || e.target.closest('.reaction-chip')) return;
        const el = e.currentTarget;
        press.current = { x: e.clientX, y: e.clientY, timer: setTimeout(() => menu(el), 500) };
    }
    const body = message.message ?? message.text;
    const shared = !thread && sharedPostPath(body);
    const groups = summary(message, currentUserId);
    const state = message.isRead ? "Read" : message.isDelivered ? "Delivered" : "Sent";
    return <div data-message-id={id} className={"message-row " + (isMine ? "mine" : "theirs") + (selected ? " chosen" : "")}>
        {actions.choosing && <button type="button" className="selection-check" aria-label="Select message" aria-pressed={selected}
            onClick={() => actions.toggle(id)}>{selected ? <CheckCircle2/> : <Circle/>}</button>}
        <div className={"message-bubble " + (isMine ? "mine" : "theirs") + (message.photo ? " with-photo" : "")}
            tabIndex={0} aria-haspopup="dialog" role="group" aria-label="Chat message" aria-description="Hold, right-click or press Enter for actions"
            onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
            onPointerMove={e => {
                const point = press.current;
                if (point && Math.hypot(point.x - e.clientX, point.y - e.clientY) > 9) cancel();
            }}
            onContextMenu={e => {
                if (e.target.closest("dialog")) return;
                e.preventDefault();
                if (!held.current || e.pointerType === "mouse") { held.current = false; menu(e.currentTarget); }
            }}
            onKeyDown={e => {
                if (e.target !== e.currentTarget || !["Enter", " ", "ContextMenu", "F10"].includes(e.key)) return;
                if (e.key === "F10" && !e.shiftKey) return;
                e.preventDefault();
                if (!e.repeat) actions.show(message, e.currentTarget);
            }}
            onClickCapture={e => {
                if (e.target.closest("dialog")) return;
                if (held.current && e.detail) { held.current = false; e.preventDefault(); e.stopPropagation(); return; }
                if (actions.choosing) { e.preventDefault(); e.stopPropagation(); actions.toggle(id); }
            }}>
            {thread && !isMine && <strong className="message-author" dir="auto">{message.author}</strong>}
            {(message.photo || message.voiceMs) ?
                <ChatAttachment peer={isMine ? message.receiverId : message.senderId} thread={thread} id={id} voiceMs={message.voiceMs}/> :
                <div className="message-text" dir="auto">{shared ?
                    <a className="shared-post-link" href={shared} target="_blank" rel="noopener noreferrer">
                        <Image size={20}/> View shared post <ArrowUpRight size={16}/>
                    </a> : body}</div>}
            <div className="message-time">
                <time dateTime={message.createdAt}>{clock.format(new Date(message.createdAt))}</time>
                {isMine && !thread && <span className={"message-ticks is-" + state.toLowerCase()} role="img"
                    aria-label={state} title={state}>{state === "Sent" ? "✓" : "✓✓"}</span>}
            </div>
            {groups.length > 0 && <div className="message-reactions">
                {groups.map(({ emoji, count, mine }) => <button type="button" key={emoji} className="reaction-chip"
                    aria-pressed={mine} aria-label={emoji + ", " + count + " reactions"}
                    onClick={() => actions.react(message, emoji)}>{emoji}<span>{count}</span></button>)}
            </div>}
        </div>
    </div>;
}
