import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as settle } from "node:timers/promises";
import { createMobileHistory } from "../src/hooks/mobileHistory.js";

function fixture() {
    const inbox = { key: "inbox", idx: 1 };
    const chat = { key: "conversation", idx: 2, usr: { chatPeer: "friend", fromInbox: true } };
    const entries = [inbox, chat];
    const history = {
        get state() { return entries.at(-1); },
        pushState(value) { entries.push(value); },
        replaceState(value) { entries[entries.length - 1] = value; },
        back() {
            entries.pop();
            let consumed = false;
            layers.onPop({ state: history.state, stopImmediatePropagation() { consumed = true; } });
            return consumed;
        }
    };
    const layers = createMobileHistory(history);
    return { entries, history, chat, inbox, ...layers };
}

test("nested sheets close in order before Back reaches the inbox", async () => {
    const { register, entries, history, chat, inbox } = fixture();
    const closed = [];
    const parent = register(() => { closed.push("editor"); parent(); });
    const child = register(() => { closed.push("confirm"); child(); });
    await settle();
    assert.equal(entries.length, 3);
    assert.deepEqual(history.state, { ...chat, chatnovaLayer: true });
    assert.equal(history.back(), true);
    await settle();
    assert.deepEqual(closed, ["confirm"]);
    assert.equal(history.back(), true);
    await settle();
    assert.deepEqual(closed, ["confirm", "editor"]);
    assert.equal(history.state, chat);
    assert.equal(history.back(), false);
    assert.equal(history.state, inbox);
});

test("a busy dialog can refuse Back and a manual close consumes just its own entry", async () => {
    const { register, history, entries, chat } = fixture();
    let attempts = 0;
    const close = register(() => attempts++);
    await settle();
    history.back();
    await settle();
    assert.equal(entries.length, 3);
    close();
    await settle();
    assert.equal(attempts, 1);
    assert.equal(history.state, chat);
});

test("remounts, sheet swaps and navigating from a sheet leave no extra entry", async () => {
    const { register, history, entries } = fixture();
    register(assert.fail)();
    const close = register(assert.fail);
    await settle();
    close();
    const finish = register(assert.fail);
    await settle();
    assert.equal(entries.length, 3);
    const profile = { key: "profile", idx: 2 };
    history.replaceState(profile);
    finish();
    await settle();
    assert.equal(history.state, profile);
    assert.equal(history.back(), false);
});
