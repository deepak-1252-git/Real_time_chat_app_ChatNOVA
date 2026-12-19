import { test } from "node:test";
import assert from "node:assert/strict";
import { sharedPostPath, postPath, postLoginPath } from "../src/auth/postLinks.js";

const id = "000000000000abcdef123456";
test("chat shares use canonical internal links that survive sign-in", () => {
    const path = sharedPostPath("/posts/" + id);
    assert.equal(path, postPath(id));
    assert.equal(postLoginPath(path), "/login?post=" + id);
});

test("other chat text remains text", () => {
    for (const value of [null, {}, "/posts/", "/posts/" + id + "/photo", "/posts/" + id + "?next=/",
        "/posts/" + id + "#", "/posts/" + id + "\n", "https://example.test/posts/" + id, "See /posts/" + id,
        "//posts/" + id, "/posts/../login", "/posts/" + id.toUpperCase()]) {
        assert.equal(sharedPostPath(value), null);
    }
});
