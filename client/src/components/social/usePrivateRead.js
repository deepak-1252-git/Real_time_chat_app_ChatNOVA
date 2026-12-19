import { readSnapshot } from "../../cache/conditional";
import { useQuery } from "@tanstack/react-query";
import { denied } from "../../cache/client";

// Keys always include resource identity and pagination. Never show another page as a placeholder.
export function usePrivateRead(queryKey, read, { freshOnOpen = false } = {}) {
    const { data, error, refetch, isFetchedAfterMount, isFetching, isPaused } = useQuery({
        ...(freshOnOpen && { refetchOnMount: "always", gcTime: 0 }),
        queryKey,
        queryFn: async ({ signal }) => {
            const controller = new AbortController();
            const stop = () => controller.abort();
            signal.addEventListener("abort", stop, { once: true });
            const timer = setTimeout(stop, 10000);
            try {
                return await readSnapshot(queryKey, controller.signal, read);
            } catch (err) {
                if (denied(err)) {
                    // Replace even a previously successful response on access loss.
                    return { unavailable: true, reason: err.message, status: err.status };
                }
                if (controller.signal.aborted) throw new Error("Could not refresh. Try again.");
                throw err;
            } finally {
                clearTimeout(timer);
                signal.removeEventListener("abort", stop);
            }
        }
    });
    // A story can become unavailable while the viewer is closed. Wait for
    // its authenticated metadata before mounting the cached photo.
    if (freshOnOpen) {
        if (!isFetchedAfterMount && (isFetching || isPaused)) return [null, () => refetch()];
        if (error) return [{ message: error.message, retry: true }, () => refetch()];
    }
    const result = data?.unavailable ? { message: data.reason, status: data.status, retry: data.status !== 404 } :
        data !== undefined ? { value: data } : error ? { message: error.message, retry: true } : null;
    return [result, () => refetch()];
}
