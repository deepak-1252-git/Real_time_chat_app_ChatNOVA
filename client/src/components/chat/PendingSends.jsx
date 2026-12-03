export default function PendingSends({ items, connected, retry, remove }) {
    if (!items.length) return null;
    return <section className="pending-sends" aria-label="Pending sends">
        {items.map(item => <div className="pending-send" key={item.clientMessageId}>
            <p>{item.message}</p>
            <span role="status">{item.state === "sending" ? "Sending…" : item.detail || "Waiting for confirmation."}</span>
            {item.state === "waiting" && <button type="button" disabled={!connected} onClick={() => retry(item.clientMessageId)}>Retry</button>}
            {item.state !== "sending" && <button type="button" onClick={() => remove(item.clientMessageId)}>Dismiss</button>}
        </div>)}
    </section>;
}
