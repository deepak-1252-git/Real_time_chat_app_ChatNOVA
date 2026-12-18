import { UsersRound } from "lucide-react";
import { useState } from "react";
import "../../styles/groups.css";

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export default function GroupSection({ inbox, current, select, manage, query }) {
    const [expanded, setExpanded] = useState(false);
    const filter = query.trim().toLocaleLowerCase();
    const matches = inbox.rows.filter(g => g.name.toLocaleLowerCase().includes(filter));
    const all = expanded || filter;
    const visible = all ? matches : matches.slice(0, 3);
    const hiddenUnread = all ? 0 : matches.slice(3).reduce((sum, group) => sum + group.unread, 0);
    if (!matches.length && !inbox.error && !inbox.more) return null;
    return <>
        <section className="group-section" aria-label="Groups">
            <div className="inbox-divider"><h2>Groups</h2>
                {!filter && matches.length > 3 && <button type="button" aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}>{expanded ? "Show less" : "Show all"}
                    {hiddenUnread > 0 && <span className="inbox-count">{hiddenUnread}</span>}
                </button>}
            </div>
            {visible.map(group => {
                const { id, name, role, last, unread, ownerName } = group;
                const invited = role === "invited";
                return <button type="button" className="inbox-row group-row" key={id} data-group={id}
                    aria-current={current === id ? "true" : undefined} aria-haspopup={invited ? "dialog" : undefined}
                    onClick={e => invited ? manage(id, e.currentTarget) : select(id)}>
                    <span className="group-avatar"><UsersRound size={21} aria-hidden="true" /></span>
                    <span className="inbox-copy"><strong dir="auto">{name}</strong><span>
                        {invited ? "Invitation from " + ownerName : last ? (last.mine ? "You" : last.author) + " · " + last.text :
                            "Start a group conversation"}
                    </span></span>
                    <span className="inbox-meta">
                        {last && <time dateTime={last.createdAt}>{time.format(new Date(last.createdAt))}</time>}
                        {invited && <span className="group-invite-label">Review</span>}
                        {unread > 0 && <span className="inbox-count" aria-label={unread + " unread group messages"}>{unread > 99 ? "99+" : unread}</span>}
                    </span>
                </button>;
            })}
            {inbox.error && <div role="alert" className="inbox-feedback">Couldn’t refresh groups. <button onClick={inbox.retry}>Retry</button></div>}
            {inbox.more && (all || matches.length <= 3) && <button type="button" className="group-more" disabled={inbox.busy}
                onClick={inbox.loadMore}>Load more groups</button>}
        </section>
        <div className="inbox-divider"><h2>Direct messages</h2></div>
    </>;
}
