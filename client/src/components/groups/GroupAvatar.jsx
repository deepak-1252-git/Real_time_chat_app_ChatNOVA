import { UsersRound } from "lucide-react";
import { authFetch } from "../../auth/webSession";
import { useMedia } from "../../cache/useMedia";

// Share a single authorized download across the inbox, conversation and
// group details. Replacing an icon also changes its cache key.
function IconPhoto({ id, icon }) {
    const base = import.meta.env.VITE_API_URL || "";
    const { url, blob } = useMedia(["media", "group", id, "icon", icon], signal =>
        authFetch(base + "/api/groups/" + id + "/icon/" + icon, { signal, cache: "no-store" }));
    return url && blob?.type === "image/jpeg" ? <img src={url} alt=""/> : <UsersRound size={21} aria-hidden="true"/>;
}
export default function GroupAvatar({ group: { id, icon } }) {
    return <span className="group-avatar" role="img" aria-label="Group">
        {icon ? <IconPhoto id={id} icon={icon}/> : <UsersRound size={21} aria-hidden="true"/>}
    </span>;
}
