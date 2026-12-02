import { Component, createRef } from "react";
import MessageBubble from "./MessageBubble";

export default class MessageList extends Component {
    list = createRef();
    lastScrollTop = 0;

    componentDidMount() {
        this.list.current.scrollTop = this.list.current.scrollHeight;
        this.lastScrollTop = this.list.current.scrollTop;
    }

    getSnapshotBeforeUpdate(previous) {
        const { messages, pagination } = this.props;
        if (messages === previous.messages && pagination.cursor === previous.pagination.cursor &&
            pagination.state === previous.pagination.state && previous.historyState === this.props.historyState) return null;
        const el = this.list.current;
        const top = el.getBoundingClientRect().top;
        const oldFirst = previous.messages[0]?._id;
        const newFirst = messages[0]?._id;
        const appended = messages.at(-1)?._id !== previous.messages.at(-1)?._id;
        if (!previous.messages.length || (appended && oldFirst === newFirst &&
            (el.scrollHeight - el.scrollTop - el.clientHeight < 64 ||
                String(messages.at(-1)?.senderId) === String(this.props.currentUserId)))) return { bottom: true };

        // Measure the row the reader can see immediately before React mutates the DOM.
        // Someone can scroll (or receive a live message) while the request is pending.
        const rows = el.getElementsByClassName("message-row");
        let lo = 0, hi = rows.length;
        while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (rows[mid].getBoundingClientRect().bottom <= top) lo = mid + 1;
            else hi = mid;
        }
        const row = rows[lo];
        return row ? {
            row, offset: row.getBoundingClientRect().top - top,
            pagerFocused: document.activeElement?.closest(".history-pager")?.parentNode === el
        } : null;
    }

    componentDidUpdate(_previous, _state, snapshot) {
        if (!snapshot) return;
        const el = this.list.current;
        if (snapshot.bottom) el.scrollTop = el.scrollHeight;
        else if (snapshot?.row.isConnected) {
            el.scrollTop += snapshot.row.getBoundingClientRect().top - el.getBoundingClientRect().top - snapshot.offset;
        }
        if (snapshot.pagerFocused && !this.props.pagination.cursor) el.focus({ preventScroll: true });
        this.lastScrollTop = el.scrollTop;
    }

    onScroll = event => {
        const position = event.currentTarget.scrollTop;
        const { pagination } = this.props;
        if (position < this.lastScrollTop && position < 96 && pagination.cursor && pagination.state === "idle") {
            pagination.loadOlder();
        }
        this.lastScrollTop = position;
    };

    render() {
        const { messages, currentUserId, onReact, historyState, retryHistory, pagination } = this.props;
        return <div className="message-list paged-history" ref={this.list} onScroll={this.onScroll}
            tabIndex={0} aria-label="Conversation history" role="region">
            {pagination.cursor && <div className="history-pager">
                {pagination.state === "error" && <span role="alert">Could not load older messages.</span>}
                <button type="button" aria-disabled={pagination.state === "loading"} onClick={pagination.loadOlder}>
                    {pagination.state === "loading" ? "Loading older messages…" :
                        pagination.state === "error" ? "Retry older messages" : "Load older messages"}
                </button>
            </div>}
            {historyState === "loading" && <p className="thread-status" role="status">Loading conversation…</p>}
            {historyState === "error" && <div className="thread-status" role="alert">Could not load conversation. <button onClick={retryHistory}>Retry</button></div>}
            {!messages.length && historyState === "ready" && <div className="no-messages"><p>No messages yet.</p><span>Send the first message.</span></div>}
            {messages.map(message => <MessageBubble key={message._id} message={message}
                isMine={String(message.senderId) === String(currentUserId)} currentUserId={currentUserId} onReact={onReact} />)}
        </div>;
    }
}
