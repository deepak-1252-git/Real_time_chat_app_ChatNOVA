import { authFetch } from "../../auth/webSession";
import { generation } from "../../cache/client";

const api = import.meta.env.VITE_API_URL || "";
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const validPhoto = file => file && ["image/jpeg", "image/png"].includes(file.type) &&
    file.size > 0 && file.size <= 10_000_000;

async function checked(response) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw fail(data.message || "Could not upload this attachment.", response.status);
    return data;
}

async function sha256(blob) {
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

// Only the file and server-signed parameters go to the provider. The session
// bearer and message metadata are used exclusively on our own API.
export async function stage(kind, key, blob, signal, peer, thread) {
    const epoch = generation();
    const digest = await sha256(blob);
    if (epoch !== generation()) throw fail("Session changed. Reopen the conversation.");
    const ticket = await checked(await authFetch(api + "/api/media/sign", {
        method: "POST", signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, key, peer, group: thread?.id, membership: thread?.membership, digest, bytes: blob.size })
    }));
    if (ticket.action === "legacy") return null;
    if (ticket.action === "upload") {
        const url = new URL(ticket.url);
        if (url.origin !== "https://api.cloudinary.com" || ticket.fields?.type !== "authenticated") {
            throw fail("Invalid media destination.");
        }
        const form = new FormData();
        for (const [field, value] of Object.entries(ticket.fields)) form.set(field, value);
        form.set("file", blob, kind === "voice" ? "recording.wav" : blob.type === "image/png" ? "sticker.png" : "photo.jpg");
        const response = await fetch(url, { method: "POST", body: form, signal,
            redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" });
        if (!response.ok) throw fail("Media upload failed. Please retry.", response.status);
        const receipt = await response.json();
        if (receipt.public_id !== ticket.fields.public_id || receipt.type !== "authenticated") {
            throw fail("Upload confirmation did not match. Please retry.");
        }
    } else if (ticket.action !== "confirmed") throw fail("Unexpected media response.");
    if (!ticket.assetId || epoch !== generation()) throw fail("Session changed. Reopen the conversation.");
    return ticket.assetId;
}

export async function sendAttachment(kind, peer, key, blob, signal, thread, replyTo) {
    const query = new URLSearchParams();
    if (kind === "sticker") {
        kind = "photo";
        query.set("sticker", "1");
    }
    if (replyTo) query.set("replyTo", replyTo);
    const assetId = await stage(kind, key, blob, signal, peer, thread);
    const path = kind === "photo" ? "photos/" : "voice/";
    const resource = thread ? "/api/groups/" + thread.id + "/messages/attachments/" + kind + "/" + thread.membership + "/" + key
        : "/api/messages/" + path + peer + "/" + key;
    return checked(await authFetch(api + resource + (query.toString() ? "?" + query : ""), {
        method: "POST", signal, headers: { "Content-Type": assetId ? "application/json" : blob.type },
        body: assetId ? JSON.stringify({ assetId }) : blob
    }));
}
