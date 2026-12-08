const postIdPattern = /^[a-f0-9]{24}$/i;

export function postPath(id) {
    return typeof id === "string" && postIdPattern.test(id) ? "/posts/" + id.toLowerCase() : null;
}

export function storyPath(id) {
    if (id === "all") return "/stories";
    return typeof id === "string" && postIdPattern.test(id) ? "/stories/" + id.toLowerCase() : null;
}

// Carry only known social destinations through login.
export function postLoginPath(pathname, expired = false) {
    const id = /^\/posts\/([a-f0-9]{24})\/?$/i.exec(pathname)?.[1];
    const story = /^\/stories(?:\/([a-f0-9]{24}))?\/?$/i.exec(pathname);
    const query = new URLSearchParams();
    if (expired) query.set("reason", "session-ended");
    if (story) query.set("story", story[1]?.toLowerCase() || "all");
    if (id) query.set("post", id.toLowerCase());
    return query.size ? "/login?" + query : "/login";
}
