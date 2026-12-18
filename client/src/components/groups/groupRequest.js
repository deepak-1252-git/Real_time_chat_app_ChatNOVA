import { snapshotFetch } from "../../cache/conditional";

export async function groupRequest(path, method = "GET", body, signal) {
    const response = await snapshotFetch(import.meta.env.VITE_API_URL + "/api/groups" + path, {
        method, signal, cache: "no-store", ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    });
    if (response.status === 204) return;
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data.message || "Could not complete the group request.");
        error.status = response.status;
        throw error;
    }
    return data;
}

