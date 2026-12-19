import { Link } from "react-router-dom";
import { storyQueue } from "./storyPlayback";

export default function StoryLink({ rows, item, onOpen, children, className }) {
    return <Link className={className} to={"/stories/" + item._id} aria-haspopup="dialog"
        aria-label={"View story by " + item.username}
        onClick={event => {
            // Modified clicks and the browser's Copy Link keep a real deep link.
            if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onOpen(storyQueue(rows, item._id));
        }}>
        {children}
    </Link>;
}
