import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { usePrivateRead } from "../social/usePrivateRead";
import { groupRequest } from "./groupRequest";
import { cache } from "../../cache/client";
import { groupInboxKey } from "../../cache/groups";
import GroupThread from "./GroupThread";

export default function GroupPane({ id, ...props }) {
    if (!/^[0-9a-f]{24}$/.test(id)) return <Unavailable onBack={props.onBack} />;
    return <Conversation id={id} {...props} />;
}

function Unavailable({ onBack, retry, loading }) {
    return <main className="group-thread group-state">
        <p role="status">{loading ? "Opening group…" : retry ? "Couldn’t load this group." : "Group conversation unavailable."}</p>
        {retry && <button onClick={retry}>Retry</button>}
        <button onClick={onBack}><ArrowLeft size={18}/> Back to inbox</button>
    </main>;
}

function Conversation({ id, ...props }) {
    // Persist an unsent draft across a roster refresh only for this seat.
    const [draft, setDraft] = useState(null);
    const [result, retry] = usePrivateRead(["groups", "detail", id], signal =>
        groupRequest("/" + id, "GET", null, signal));
    // Only a current inbox seat can select the matching offline history.
    const preview = !result?.status && cache.getQueryData(groupInboxKey)?.pages
        .flatMap(page => page.groups).find(row => row.id === id && row.membership);
    const group = result?.value || (preview && { ...preview, seatId: preview.membership });
    if (!group || group.role === "invited") {
        return <Unavailable onBack={props.onBack} retry={result?.retry && retry} loading={!result} />;
    }
    const membership = group.seatId || id;
    return <GroupThread key={membership} thread={{ id, name: group.name, icon: group.icon, membership }}
        draft={draft?.membership === membership ? draft.text : ""}
        onDraft={text => setDraft(text ? { membership, text } : null)} {...props} />;
}
