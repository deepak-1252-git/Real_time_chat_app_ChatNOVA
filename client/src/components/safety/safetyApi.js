import { authFetch } from "../../auth/webSession";

export async function safetyRequest(path, method = "GET", body, signal) {
    const response = await authFetch(import.meta.env.VITE_API_URL + "/api/safety/" + path, {
        method, signal, ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Please try again.");
    return result;
}

export function publishSafetyChange(peer) {
    window.dispatchEvent(new CustomEvent("chatnova-safety", { detail: peer }));
}
