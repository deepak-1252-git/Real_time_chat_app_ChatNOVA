import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

// Share bytes, not blob URLs. A mounted viewer can release its URL without breaking another.
export function useMedia(queryKey, load, automatic = true) {
    const { data, error, isFetching, refetch } = useQuery({
        queryKey, enabled: automatic, staleTime: Infinity, gcTime: 180000,
        queryFn: async ({ signal }) => {
            const response = await load(signal);
            if (!response.ok) throw new Error("Attachment unavailable.");
            return response.blob();
        }
    });
    const [source, setSource] = useState(null);
    useEffect(() => {
        if (!data) return;
        const url = URL.createObjectURL(data);
        setSource({ data, url });
        return () => URL.revokeObjectURL(url);
    }, [data]);
    return { blob: data, url: source && source.data === data ? source.url : "", busy: isFetching,
        error: error?.message, open: () => refetch({ cancelRefetch: false }) };
}
