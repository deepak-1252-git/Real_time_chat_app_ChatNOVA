// Both the browser bundle and the Vercel rewrite must select the same route.
export function sessionProxyEnabled(env) {
    if (env.VITE_WEB_SESSION_PROXY !== undefined) return env.VITE_WEB_SESSION_PROXY === "true";
    return env.VERCEL === "1" && Boolean(env.VITE_API_URL);
}
