import { generation } from "../../cache/client";
import { stage } from "../media/transfer";
import { storiesApi } from "./postsApi";

// One draft keeps its export, publish key and upload receipt until the crop changes.
// Replaying after a lost response must use the same request and exact file bytes.
export async function shareStory(draft, caption, editor, signal) {
    const session = generation();
    function checkSession() {
        signal.throwIfAborted();
        if (generation() !== session) throw new Error("Your session changed. Reopen the story editor.");
    }
    draft.photo ??= await editor.exportPhoto();
    checkSession();
    if (!draft.key) {
        const response = await storiesApi("publish-key", { method: "POST", signal });
        draft.key = (await response.json()).key;
        checkSession();
    }
    if (draft.assetId === undefined) {
        draft.assetId = await stage("story", draft.key, draft.photo, signal);
        checkSession();
    }
    const options = { method: "POST", signal };
    if (draft.assetId) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify({ assetId: draft.assetId, caption });
    } else {
        options.body = new FormData();
        options.body.set("photo", draft.photo, "story.jpg");
        options.body.set("caption", caption);
    }
    draft.submitted = true;
    const response = await storiesApi(draft.key, options);
    const result = await response.json();
    checkSession();
    if (!result.id) throw new Error("Missing story confirmation.");
    return result.id;
}
