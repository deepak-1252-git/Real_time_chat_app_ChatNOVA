import { useEffect, useState } from "react";
import VoicePlayer from "./VoicePlayer";
import PendingSend from "./PendingSends";
import { Clock3, X } from "lucide-react";


export function UploadBubble({ item }) {
    const [url, setUrl] = useState("");
    const photo = item.kind === "photo" || item.kind === "sticker";
    useEffect(() => {
        if (!item.blob) return;
        const src = URL.createObjectURL(item.blob);
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [item.blob, photo]);
    if (item.kind === "text") return <PendingSend item={item}/>;
    return <div className="message-row mine">
        <div className="message-bubble mine upload-card">
            {photo ? <div className="chat-photo inline-photo" data-sticker={item.kind === "sticker"}>{url && <img src={url} alt="Sending photo"/>}</div> :
                url && <VoicePlayer blob={item.blob} url={url} duration={(item.blob.size - 44) / 32000}/>}
            {item.waiting ? <div className="upload-failure" role="status">
                <Clock3 size={15}/> Waiting for connection
                <button type="button" onClick={item.remove} aria-label="Discard upload"><X size={16}/></button>
            </div> : item.error ? <div className="upload-failure" role="alert">
                <span>{item.error}</span>
                <button type="button" onClick={item.retry}>Retry</button>
                <button type="button" onClick={item.remove} aria-label="Discard upload"><X size={16}/></button>
            </div> : <span className="upload-ring" role="progressbar" aria-label={"Sending " + (photo ? "photo" : "voice note")}/>}
        </div>
    </div>;
}
