import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { checkDimensions } from "../media/photoLimits";
import { stage, validPhoto } from "../media/transfer";

async function square(file) {
    if (!validPhoto(file)) throw new Error("Choose a JPEG or PNG up to 10 MB.");
    checkDimensions(await file.arrayBuffer());
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, 256, 256);
        const size = Math.min(bmp.width, bmp.height);
        ctx.drawImage(bmp, (bmp.width - size) / 2, (bmp.height - size) / 2, size, size, 0, 0, 256, 256);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .82));
        if (!blob || blob.size > 65536) throw new Error("Choose a smaller image.");
        return blob;
    } finally { bmp.close(); }
}

export default function GroupEdit({ group, busy, action }) {
    const [name, setName] = useState(group.name);
    const [photo, setPhoto] = useState(undefined);
    const [loading, setLoading] = useState(false);
    const [problem, setProblem] = useState("");
    const input = useRef(null);
    const preview = photo?.url;
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
    async function choose(event) {
        const file = event.target.files[0];
        event.target.value = "";
        if (!file) return;
        setProblem("");
        setLoading(true);
        try {
            const blob = await square(file);
            if (input.current) setPhoto({ blob, key: crypto.randomUUID(), url: URL.createObjectURL(blob) });
        } catch (err) { setProblem(err.message || "Could not open this image."); }
        finally { setLoading(false); }
    }
    function save(event) {
        event.preventDefault();
        action("/" + group.id, "PATCH", "Group updated.", async signal => {
            let icon;
            if (photo === null) icon = null;
            if (photo) {
                const { key, blob } = photo;
                const assetId = await stage("icon", key, blob, signal, undefined, { id: group.id, membership: group.id });
                icon = assetId ? { key, assetId } : { jpeg: btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()))) };
            }
            return { name: name.trim(), icon };
        });
    }
    return <form className="group-edit" onSubmit={save}>
        <label>Group name<input maxLength={60} value={name} required onChange={e => setName(e.target.value)}/></label>
        <input type="file" hidden ref={input} accept="image/jpeg,image/png" aria-label="Choose group icon" onChange={choose}/>
        <div className="group-actions">
            {preview && <img src={preview} alt="New icon preview"/>}
            <button type="button" disabled={loading || busy} onClick={() => input.current?.click()}><ImagePlus size={16}/> Change icon</button>
            {(photo || (group.icon && photo !== null)) && <button type="button" disabled={busy || loading}
                onClick={() => setPhoto(group.icon ? null : undefined)}>Remove icon</button>}
            <button className="group-primary" disabled={loading || busy || !name.trim() ||
                (name.trim() === group.name && photo === undefined)}>Save changes</button>
        </div>
        {problem && <p role="alert">{problem}</p>}
    </form>;
}
