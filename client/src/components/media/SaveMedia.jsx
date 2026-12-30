import { useState } from "react";
import { Download } from "lucide-react";
import { android } from "../../android/bridge";
import { sharedMedia } from "./stickers";

function base64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

export default function SaveMedia({ blob, url }) {
    const [label, setLabel] = useState("Save");
    async function save() {
        if (!blob || label === "Saving…") return;
        setLabel("Saving…");
        const type = blob.type.split(";")[0];
        try {
            if (android) {
                const result = await sharedMedia.save({ type, data: await base64(blob) });
                setLabel(result.saved ? "Saved" : "Save");
            } else {
                const link = document.createElement("a");
                link.href = url;
                link.download = "ChatNOVA-" + Date.now() + (type === "audio/wav" ? ".wav" : type === "image/png" ? ".png" : ".jpg");
                document.body.append(link);
                link.click();
                link.remove();
                setLabel("Download again");
            }
        } catch { setLabel("Retry save"); }
    }
    return <div className="media-download">
        <button type="button" onClick={save} aria-live="polite" disabled={label === "Saving…"}>
            <Download size={16}/>{label}
        </button>
    </div>;
}
