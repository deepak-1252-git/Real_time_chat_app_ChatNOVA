import { Heart } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import PhotoLightbox from "../media/PhotoLightbox";
import TextOverlay from "../media/TextOverlay";

export default function PhotoViewer({ src, alt, caption, onLike, saveBlob }) {
    const [open, setOpen] = useState(false);
    const timer = useRef(null);
    const [burst, setBurst] = useState(0);
    useEffect(() => () => { clearTimeout(timer.current); timer.current = null; }, [src]);
    function activate(event) {
        if (!onLike || event.detail === 0) {
            clearTimeout(timer.current);
            timer.current = null;
            return setOpen(true);
        }
        if (timer.current !== null) {
            clearTimeout(timer.current);
            timer.current = null;
            onLike();
            setBurst(n => n + 1);
        } else timer.current = setTimeout(() => { timer.current = null; setOpen(true); }, 250);
    }
    return <>
        <button className="photo-thumbnail" type="button" aria-label={"Enlarge photo: " + alt} aria-description={caption || undefined}
            onClick={activate}>
            <img src={src} alt={alt} />
            {burst > 0 && <Heart key={burst} aria-hidden="true" className="photo-love" fill="currentColor" onAnimationEnd={() => setBurst(0)}/>}
            <TextOverlay text={caption} />
        </button>
        {open && <PhotoLightbox src={src} saveBlob={saveBlob} alt={alt} caption={caption} onClose={() => setOpen(false)} />}
    </>;
}
