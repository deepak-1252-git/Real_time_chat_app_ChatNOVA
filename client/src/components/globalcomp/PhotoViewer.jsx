import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export default function PhotoViewer({ src, alt }) {
    const [open, setOpen] = useState(false);
    const dialog = useRef(null);
    useEffect(() => {
        if (!open) return;
        const el = dialog.current;
        el.showModal();
        return () => el.close();
    }, [open]);
    return (
        <>
            <button
                className="photo-thumbnail"
                type="button"
                aria-label={"Enlarge photo: " + alt}
                onClick={() => setOpen(true)}
            >
                <img src={src} alt={alt} />
            </button>
            {open && (
                <dialog
                    ref={dialog}
                    className="photo-lightbox"
                    aria-label="Photo viewer"
                    onCancel={(e) => {
                        e.preventDefault();
                        setOpen(false);
                    }}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setOpen(false);
                    }}
                >
                    <button type="button" aria-label="Close photo" onClick={() => setOpen(false)}>
                        <X size={21} />
                    </button>
                    <figure>
                        <img src={src} alt={alt} />
                        <figcaption>{alt}</figcaption>
                    </figure>
                </dialog>
            )}
        </>
    );
}
