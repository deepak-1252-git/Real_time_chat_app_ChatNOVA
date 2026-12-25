export function mentionAt(value, caret) {
    const match = /(?:^|[^\p{L}\p{M}\p{N}_@.+%/-])@([a-zA-Z0-9_]{0,20})$/u.exec(value.slice(0, caret));
    if (!match) return null;
    const start = caret - match[1].length - 1;
    const tail = /^[A-Za-z0-9_]*/.exec(value.slice(caret))[0];
    return { start, end: caret + tail.length, query: match[1] };
}

export function insertMention(text, part, username) {
    const head = text.slice(0, part.start) + "@" + username + " ";
    return { text: head + text.slice(part.end).replace(/^ /, ""), caret: head.length };
}
