import { useEffect, useState } from "react";
import { Mic, X } from "lucide-react";
import { voiceTime } from "./voiceRecording";

export function UploadBubble({ item }) {
    const [url, setUrl] = useState("");
    const photo = item.kind === "photo";
    useEffect(() => {
        if (!photo) return;
        const src = URL.createObjectURL(item.blob);
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [item.blob, photo]);
    return <div className="message-row mine">
        <div className="message-bubble mine upload-card">
            {photo ? <div className="chat-photo inline-photo">{url && <img src={url} alt="Sending photo"/>}</div> :
                <div className="upload-note"><Mic size={19}/> Voice note · {voiceTime(Math.ceil((item.blob.size - 44) / 32000))}</div>}
            {item.error ? <div className="upload-failure" role="alert">
                <span>{item.error}</span>
                <button type="button" onClick={item.retry}>Retry</button>
                <button type="button" onClick={item.remove} aria-label="Discard upload"><X size={16}/></button>
            </div> : <span className="upload-ring" role="progressbar" aria-label={"Sending " + (photo ? "photo" : "voice note")}/>}
        </div>
    </div>;
}
