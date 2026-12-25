import { UsersRound } from "lucide-react";
import { useEffect, useRef } from "react";
import "../../styles/groups.css";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function GroupRow({ group, current, select, manage, warm }) {
    const { id, name, role, last, unread, ownerName } = group;
    const invited = role === "invited";
    const press = useRef(null);
    const opened = useRef(false);

    function cancel() {
        clearTimeout(press.current?.timer);
        press.current = null;
    }
    useEffect(() => cancel, []);
    function details(button) {
        cancel();
        if (opened.current) return;
        opened.current = true;
        manage(id, button);
    }
    function start(event) {
        cancel();
        if (!event.isPrimary || event.button !== 0) return;
        opened.current = false;
        const button = event.currentTarget;
        press.current = { x: event.clientX, y: event.clientY,
            timer: setTimeout(() => details(button), 520) };
    }

    return <button type="button" className="inbox-row group-row" data-group={id}
        aria-current={current === id ? "true" : undefined}
        aria-haspopup={invited ? "dialog" : undefined} title="Hold or right-click for group details"
        onPointerEnter={() => !invited && warm?.()} onFocus={() => !invited && warm?.()}
        onPointerDown={event => { if (!invited) warm?.(); start(event); }} onPointerMove={event => {
            const first = press.current;
            if (first && Math.hypot(event.clientX - first.x, event.clientY - first.y) > 9) cancel();
        }}
        onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
        onContextMenu={event => {
            event.preventDefault();
            if (event.button === 2 && event.nativeEvent.pointerType !== "touch") opened.current = false;
            details(event.currentTarget);
        }}
        onKeyDown={event => {
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                event.preventDefault();
                opened.current = false;
                details(event.currentTarget);
            }
        }}
        onClick={event => {
            if (opened.current && event.detail !== 0) return;
            if (invited) manage(id, event.currentTarget);
            else select(id);
        }}>
        <span className="group-avatar" role="img" aria-label="Group"><UsersRound size={21} aria-hidden="true" /></span>
        <span className="inbox-copy"><strong dir="auto">{name}</strong><span>
            {invited ? "Invitation from " + ownerName : last ? (last.mine ? "You" : last.author) + " · " + last.text :
                "Start a group conversation"}
        </span></span>
        <span className="inbox-meta">
            {last && <time dateTime={last.createdAt}>{time.format(new Date(last.createdAt))}</time>}
            {invited && <span className="group-invite-label">Review</span>}
            {unread > 0 && <span className="inbox-count" aria-label={unread + " unread group messages"}>{unread > 99 ? "99+" : unread}</span>}
        </span>
    </button>;
}
