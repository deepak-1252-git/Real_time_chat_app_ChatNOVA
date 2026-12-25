const postIdPattern = /^[a-f0-9]{24}$/i;

export function postPath(id) {
    return typeof id === "string" && postIdPattern.test(id) ? "/posts/" + id.toLowerCase() : null;
}

export function profilePath(id) {
    if (id === "me") return "/chat?view=profile";
    return typeof id === "string" && postIdPattern.test(id) ? "/chat?user=" + id.toLowerCase() : null;
}

export function groupPath(id) {
    return typeof id === "string" && postIdPattern.test(id) ? "/chat?group=" + id.toLowerCase() : null;
}

export function storyPath(id) {
    if (id === "all") return "/stories";
    return typeof id === "string" && postIdPattern.test(id) ? "/stories/" + id.toLowerCase() : null;
}

// Carry only known social destinations through login.
export function postLoginPath(pathname, expired = false, search = "") {
    const id = /^\/posts\/([a-f0-9]{24})\/?$/i.exec(pathname)?.[1];
    const story = /^\/stories(?:\/([a-f0-9]{24}))?\/?$/i.exec(pathname);
    const query = new URLSearchParams();
    if (expired) query.set("reason", "session-ended");
    const input = new URLSearchParams(search);
    const person = input.get("user"), group = input.get("group"), view = input.get("view");
    if (pathname === "/chat" && view === "profile") query.set("user", "me");
    else if (pathname === "/chat" && profilePath(person)) query.set("user", person.toLowerCase());
    else if (pathname === "/chat" && groupPath(group)) query.set("group", group.toLowerCase());
    if (story) query.set("story", story[1]?.toLowerCase() || "all");
    if (id) query.set("post", id.toLowerCase());
    if (pathname === "/chat" && view === "feed" && postPath(input.get("post"))) {
        query.set("feedPost", input.get("post").toLowerCase());
    }
    return query.size ? "/login?" + query : "/login";
}

// Only exact internal post paths are interactive in chat. Leave other text alone.
export function sharedPostPath(text) {
    if (typeof text !== "string" || !text.startsWith("/posts/")) return null;
    const path = postPath(text.slice(7));
    return path === text ? path : null;
}
