import { authFetch } from "../../auth/webSession";

export async function followRequest(path, method = "GET", signal) {
    const response = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/follows" + path,
        { method, signal, cache: "no-store" });
    if (response.status === 204) return;
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Could not update follow information.");
    return data;
}
