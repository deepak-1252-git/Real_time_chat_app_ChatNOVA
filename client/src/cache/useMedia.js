import { useEffect, useState } from "react";
import { phoneCache, denied } from "./client";
import { useQuery } from "@tanstack/react-query";

// Share bytes, not blob URLs. A mounted viewer can release its URL without breaking another.
export function useMedia(queryKey, load, automatic = true) {
    const post = queryKey[1] === "post" ? queryKey[2] : null;
    const [preview, setPreview] = useState(null);
    const { data, error, isFetching, refetch } = useQuery({
        queryKey, enabled: automatic, staleTime: Infinity, gcTime: 180000,
        queryFn: async ({ signal }) => {
            const response = await load(signal);
            if (!response.ok) throw Object.assign(new Error("Attachment unavailable."), { status: response.status });
            const blob = await response.blob();
            if (phoneCache && post && !signal.aborted) void phoneCache.photo(post, blob).catch(() => {});
            return blob;
        }
    });
    useEffect(() => {
        if (!phoneCache || !post || data || denied(error)) return;
        let cancelled = false;
        phoneCache.photo(post).then(blob => {
            if (!cancelled && blob) setPreview({ post, blob });
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [post, data, error]);
    const image = data || (post && preview?.post === post && !denied(error) ? preview.blob : null);
    const [source, setSource] = useState(null);
    useEffect(() => {
        if (!image) return;
        const url = URL.createObjectURL(image);
        setSource({ image, url });
        return () => URL.revokeObjectURL(url);
    }, [image]);
    return { blob: data, url: source && source.image === image ? source.url : "", busy: isFetching,
        error: !image && error?.message, open: () => refetch({ cancelRefetch: false }) };
}
