import { snapshotFetch } from "../../cache/conditional";

export async function socialProfile(owner, options = {}) {
    const base = import.meta.env.VITE_API_URL || "";
    const response = await snapshotFetch(base + "/api/social-profiles/" + encodeURIComponent(owner),
        { ...options, cache: "no-store" });
    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const error = new Error(data.message || "Could not reach the social profile.");
        error.status = response.status;
        throw error;
    }
    return response.json();
}
