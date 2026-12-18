import { useState } from "react";
import PhotoLightbox from "../media/PhotoLightbox";
import TextOverlay from "../media/TextOverlay";

export default function PhotoViewer({ src, alt, caption }) {
    const [open, setOpen] = useState(false);
    return <>
        <button className="photo-thumbnail" type="button" aria-label={"Enlarge photo: " + alt} aria-description={caption || undefined}
            onClick={() => setOpen(true)}>
            <img src={src} alt={alt} />
            <TextOverlay text={caption} />
        </button>
        {open && <PhotoLightbox src={src} alt={alt} caption={caption} onClose={() => setOpen(false)} />}
    </>;
}
