import { useEffect, useRef, useState } from "react";
import { CheckCheck, EllipsisVertical, UserRoundPlus, UsersRound } from "lucide-react";
import { useMobileBack } from "../../hooks/useMobileBack";

export default function InboxMenu({ onCreate, onRequests, onRead, marking }) {
    const [open, setOpen] = useState(false);
    const root = useRef(null);
    const trigger = useRef(null);
    function close() {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
    }
    useMobileBack(open, close);
    useEffect(() => {
        if (!open) return;
        const node = root.current;
        const outside = event => { if (!node.contains(event.target)) setOpen(false); };
        node.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
        document.addEventListener("pointerdown", outside);
        document.addEventListener("focusin", outside);
        return () => {
            document.removeEventListener("pointerdown", outside);
            document.removeEventListener("focusin", outside);
        };
    }, [open]);

    return <div className="inbox-menu" ref={root} onKeyDown={event => {
        if (open && event.key === "Escape") { event.preventDefault(); close(); }
        if (open && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const items = Array.from(root.current.querySelectorAll('[role="menuitem"]:enabled'));
            const i = items.indexOf(document.activeElement);
            const offset = event.key === "ArrowUp" ? -1 : 1;
            items[event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
                (i + offset + items.length) % items.length]?.focus();
        }
    }}>
        <button type="button" ref={trigger} className="inbox-options" aria-label="Inbox options"
            aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            <EllipsisVertical size={21} aria-hidden="true"/>
        </button>
        {open && <div role="menu" aria-label="Inbox actions">
            <button type="button" role="menuitem" onClick={() => { close(); onCreate(trigger.current); }}>
                <UsersRound/> New group
            </button>
            <button type="button" role="menuitem" onClick={() => { close(); onRequests(); }}>
                <UserRoundPlus/> Requests
            </button>
            <button type="button" role="menuitem" disabled={marking} onClick={() => { close(); onRead(); }}>
                <CheckCheck/> Mark all read
            </button>
        </div>}
    </div>;
}
