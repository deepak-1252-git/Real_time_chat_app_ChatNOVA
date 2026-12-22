import { authFetch } from "./webSession";

const routes = {
    signup: "/api/auth/signup",
    recovery: "/api/auth/recovery",
    change: "/api/users/me/password"
};

export async function emailRequest(purpose, step, body, signal) {
    const send = purpose === "change" ? authFetch : fetch;
    const url = (import.meta.env.VITE_API_URL || "") + routes[purpose] + "/" + step;
    const response = await send(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "omit", cache: "no-store", body: JSON.stringify(body), signal
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || (step === "verify" && !data.token)) {
        throw new Error(data?.message || "Couldn’t verify your request. Please try again.");
    }
    return data;
}
