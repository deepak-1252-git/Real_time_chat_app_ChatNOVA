import { useEffect, useRef, useState } from "react";
import { EllipsisVertical, X } from "lucide-react";
import SaveMedia from "./SaveMedia";
import Modal from "./Modal";
import TextOverlay from "./TextOverlay";

export default function PhotoLightbox({ src, alt, caption, onClose, saveBlob }) {
    const [options, setOptions] = useState(false);
    const [notice, setNotice] = useState("");
    const trigger = useRef(null);
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(""), 2400);
        return () => clearTimeout(timer);
    }, [notice]);
    function closeOptions() {
        setOptions(false);
        trigger.current?.focus({ preventScroll: true });
    }
    return <Modal className={"photo-lightbox" + (saveBlob ? " shared-lightbox" : "")}
        label="Photo viewer" onDismiss={options ? closeOptions : onClose}>
        <button type="button" className="photo-close" aria-label="Close photo" onClick={onClose}><X size={21} /></button>
        {saveBlob && <>
            <button type="button" aria-label="More options" title="More options" ref={trigger}
                aria-expanded={options} onClick={() => { setNotice(""); setOptions(!options); }}>
                <EllipsisVertical size={22}/>
            </button>
            {options && <div className="photo-save-options" role="group" aria-label="Photo options">
                <SaveMedia blob={saveBlob} onDone={feedback => { closeOptions(); setNotice(feedback); }}/>
            </div>}
            {notice && <span className="photo-save-notice" role="status">{notice}</span>}
        </>}
        <figure>
            <div className="media-frame">
                <img src={src} alt={alt} />
                <TextOverlay text={caption} />
            </div>
            <figcaption>{alt}</figcaption>
        </figure>
    </Modal>;
}
