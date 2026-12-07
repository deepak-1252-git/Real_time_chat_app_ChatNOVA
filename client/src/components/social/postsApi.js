import { authFetch } from "../../auth/webSession";

export async function postsApi(path, options = {}) {
    const base = import.meta.env.VITE_API_URL || "";
    const response = await authFetch(base + "/api/v1/posts/" + path, { cache: "no-store", ...options });
    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const error = new Error(body.message || "Could not reach posts.");
        error.status = response.status;
        throw error;
    }
    return response;
}
