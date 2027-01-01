import { useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { android } from "../../android/bridge";
import { sharedMedia, stickerBlob } from "./stickers";

const extensions = { "audio/wav": "wav", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

function base64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function download(blob, extension) {
    // The menu unmounts after the click. Give the download its own short-lived URL.
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    try {
        link.href = url;
        link.download = "ChatNOVA-" + Date.now() + "." + extension;
        document.body.append(link);
        link.click();
    } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
}

export default function SaveMedia({ blob, retry, onDone }) {
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    const pending = useRef(false);

    async function save(event) {
        if (pending.current) return;
        if (retry) { void retry(); return; }
        if (!blob) return;
        const button = event.currentTarget;
        pending.current = true;
        setSaving(true);
        setFailed(false);
        try {
            const type = blob.type.split(";")[0].toLowerCase();
            if (!blob.size || !Object.hasOwn(extensions, type)) throw Error("Unsupported attachment");
            let feedback;
            if (android) {
                // The existing Android picker supports PNG, JPEG and WAV.
                const file = type === "image/webp" ? await stickerBlob(blob) : blob;
                const data = await base64(file);
                if (!button.isConnected) return;
                const result = await sharedMedia.save({ type: file.type.split(";")[0], data });
                feedback = result.saved ? "Saved" : "";
            } else {
                download(blob, extensions[type]);
                feedback = "Download started";
            }
            if (button.isConnected) onDone(feedback);
        } catch {
            setFailed(true);
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }

    const label = saving ? "Saving…" : retry || failed ? "Retry" : blob ? "Save" : "Loading…";
    const Icon = retry || failed ? RefreshCw : Download;
    return <button type="button" className="save-media-action" onClick={save}
        disabled={saving || (!blob && !retry)} aria-live="polite"
        title={retry ? "Attachment unavailable. Retry loading" : failed ? "Could not save. Retry" : "Save to device"}>
        <Icon size={18} aria-hidden="true"/>{label}
    </button>;
}
