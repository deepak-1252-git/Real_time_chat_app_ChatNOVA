import SaveMedia from "./SaveMedia";
import { X } from "lucide-react";
import Modal from "./Modal";
import TextOverlay from "./TextOverlay";

export default function PhotoLightbox({ src, alt, caption, onClose, saveBlob }) {
    return <Modal className="photo-lightbox" label="Photo viewer" onDismiss={onClose}>
        <button type="button" aria-label="Close photo" onClick={onClose}><X size={21} /></button>
        {saveBlob && <SaveMedia blob={saveBlob} url={src}/>}
        <figure>
            <div className="media-frame">
                <img src={src} alt={alt} />
                <TextOverlay text={caption} />
            </div>
            <figcaption>{alt}</figcaption>
        </figure>
    </Modal>;
}
