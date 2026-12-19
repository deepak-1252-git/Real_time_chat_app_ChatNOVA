import { publishPhoto } from "./publishPhoto";

export function shareStory(draft, caption, editor, signal) {
    return publishPhoto("story", draft, { caption }, editor, signal);
}
