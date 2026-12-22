import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import socket from "../../socket";
import { groupRequest } from "./groupRequest";

export function useGroupMembers(id, membership) {
    const query = useQuery({
        queryKey: ["groups", "roster", id, membership], gcTime: 0, refetchInterval: 20000,
        queryFn: async ({ signal }) => {
            const data = await groupRequest("/" + id + "/members", "GET", null, signal);
            if (data.membership !== membership) throw new Error("Group membership changed.");
            return data;
        }
    });
    return { members: query.error ? null : query.data?.members, muted: query.data?.muted,
        error: query.error, retry: query.refetch };
}

export function useGroupTyping({ id, membership }, members) {
    const [names, setNames] = useState([]);
    const last = useRef(0);
    const idle = useRef(null);
    useEffect(() => {
        const timers = new Map();
        function receive(event) {
            if (event.id !== id || event.membership !== membership) return;
            const name = event.username;
            const remove = () => { timers.delete(name); setNames([...timers.keys()]); };
            clearTimeout(timers.get(name));
            if (event.typing) {
                timers.set(name, setTimeout(remove, 3000));
                setNames([...timers.keys()]);
            } else remove();
        }
        const reset = () => {
            for (const timer of timers.values()) clearTimeout(timer);
            timers.clear();
            setNames([]);
        };
        socket.on("groupTyping", receive);
        socket.on("disconnect", reset);
        return () => {
            socket.off("groupTyping", receive);
            socket.off("disconnect", reset);
            for (const timer of timers.values()) clearTimeout(timer);
            clearTimeout(idle.current);
            if (last.current && socket.connected) socket.volatile.emit("groupTyping", { id, membership, typing: false });
        };
    }, [id, membership]);

    function update(typing) {
        clearTimeout(idle.current);
        if (!socket.connected) { last.current = 0; return; }
        if (typing) idle.current = setTimeout(() => update(false), 1600);
        if (typing ? Date.now() - last.current < 1050 : !last.current) return;
        last.current = typing ? Date.now() : 0;
        socket.volatile.emit("groupTyping", { id, membership, typing });
    }
    const visible = names.filter(name => members?.some(m => m.username === name));
    const label = visible.length > 1 ? visible.length + " people typing…" : visible.length ? visible[0] + " is typing…" : "";
    return { update, label };
}
