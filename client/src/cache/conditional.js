import { authFetch } from "../auth/webSession";
import { cache, httpError } from "./client";

// A validator belongs to a single query result. Do not store another copy of the
// response or let the browser persist it. The server still checks authorization.
export async function conditionalGet(url, signal, tag) {
    return authFetch(url, { signal, cache: "no-store",
        headers: tag ? { "If-None-Match": tag, "Cache-Control": "no-store" } : {} });
}

export async function readJSON(url, signal, previous) {
    const response = await conditionalGet(url, signal, previous?.etag);
    if (response.status === 304 && previous) return previous;
    if (!response.ok) throw httpError(response, "Could not refresh conversations.");
    const body = await response.json();
    if (!body.success) throw new Error("Invalid response");
    return { ...body, etag: response.headers.get("ETag") };
}

// Every private read has its own AbortSignal, including concurrent reads of different cursors.
const requests = new WeakMap();
const unchanged = Symbol("unchanged");
export async function readSnapshot(key, signal, read) {
    const previous = cache.getQueryData(key);
    const request = { tag: previous?.etag };
    requests.set(signal, request);
    try {
        const data = await read(signal);
        return request.next ? { ...data, etag: request.next } : data;
    } catch (error) {
        if (error === unchanged && previous) return cache.getQueryData(key) ?? previous;
        throw error;
    } finally {
        requests.delete(signal);
    }
}

export async function snapshotFetch(url, options) {
    const request = requests.get(options.signal);
    if (!request || (options.method && options.method !== "GET")) return authFetch(url, options);
    const response = await conditionalGet(url, options.signal, request.tag);
    if (response.status === 304) throw unchanged;
    if (response.ok) request.next = response.headers.get("ETag");
    return response;
}
