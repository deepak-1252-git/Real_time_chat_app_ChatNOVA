import { Sticker } from "./MessageTools";
import { Clock3, AlertCircle, X } from "lucide-react";

export default function PendingSend({ item }) {
    const failed = item.state !== "sending" && item.detail && item.detail !== "Waiting for connection.";
    return <div className="message-row mine" data-pending={item.key}>
        <div className="message-bubble mine in-flight">
            {item.stickerId ? <Sticker id={item.stickerId}/> : <div className="message-text" dir="auto">{item.message}</div>}
            <div className="send-state" role="status">
                {failed ? <AlertCircle size={14}/> : <Clock3 size={13}/>}
                <span>{failed ? item.detail : item.state === "sending" ? "Sending…" : "Waiting for connection"}</span>
                {failed && item.state === "waiting" && <button type="button" onClick={item.retry}>Retry</button>}
                {item.state !== "sending" && <button type="button" onClick={item.remove} aria-label="Discard pending message"><X size={14}/></button>}
            </div>
        </div>
    </div>;
}
