import { generation } from "../../cache/client";
import { stage } from "../media/transfer";
import { postsApi, storiesApi } from "./postsApi";

// A draft owns its JPEG, request ID and signed upload receipt. After a lost
// response, replay the exact publish request without a second upload.
export async function publishPhoto(kind, draft, fields, editor, signal, checkpoint = async () => {}) {
    const api = kind === "story" ? storiesApi : postsApi;
    draft.session ??= generation();
    function checkSession() {
        signal.throwIfAborted();
        if (generation() !== draft.session) throw new Error("Session changed. Reopen the editor.");
    }
    checkSession();
    draft.photo ??= await editor.exportPhoto();
    checkSession();
    if (!draft.key) {
        if (kind === "story") {
            const response = await storiesApi("publish-key", { method: "POST", signal });
            draft.key = (await response.json()).key;
            checkSession();
        } else draft.key = crypto.randomUUID();
    }
    await checkpoint(25);
    checkSession();
    if (draft.assetId === undefined) {
        draft.assetId = await stage(kind, draft.key, draft.photo, signal);
        checkSession();
    }
    const options = { method: "POST", signal };
    if (draft.assetId) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify({ assetId: draft.assetId, ...fields });
    } else {
        options.body = new FormData();
        options.body.set("photo", draft.photo, kind + ".jpg");
        for (const [name, value] of Object.entries(fields)) options.body.set(name, value);
    }
    draft.submitted = true;
    await checkpoint(draft.assetId ? 85 : 45);
    checkSession();
    const response = await api(draft.key, options);
    const result = await response.json();
    checkSession();
    if (!result.id) throw new Error("Missing publish confirmation.");
    return result.id;
}
