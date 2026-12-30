import { useDialogBack } from "../../hooks/useMobileBack";
import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

// Keep focus handling, Escape and background inertness in the native dialog.
export default function Modal({ label, className, onDismiss, children, style }) {
    const dialog = useRef(null);
    useDialogBack(dialog);
    const backdrop = useRef(false);
    useLayoutEffect(() => {
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);
    return createPortal(
        <dialog ref={dialog} className={className} style={style} aria-label={label}
            onCancel={event => { event.preventDefault(); event.stopPropagation(); onDismiss(); }}
            onPointerDown={event => { backdrop.current = event.target === event.currentTarget; }}
            onClick={event => {
                if (backdrop.current && event.target === event.currentTarget) onDismiss();
                backdrop.current = false;
            }}>
            {children}
        </dialog>, document.body
    );
}
