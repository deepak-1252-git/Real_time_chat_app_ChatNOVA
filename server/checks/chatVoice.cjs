const assert = require("node:assert/strict");
const wave = require("./fixtures/voice.cjs");

module.exports = async function checkVoice({ request, baseURL, origin, tokens, ids, key, messages, photoKey, sendPhoto }) {
    const path = "/api/messages/voice/";
    const bytes = wave();
    function send(id, data = bytes, user = 0, type = "audio/wav") {
        return fetch(baseURL + path + ids[1] + "/" + id, { method: "POST",
            headers: { Origin: origin, Authorization: "Bearer " + tokens[user], "Content-Type": type }, body: data });
    }
    assert.equal((await send(key(), bytes, 2)).status, 404);
    assert.equal((await send(key(), bytes, 0, "audio/mpeg")).status, 415);
    assert.equal((await send(key(), Buffer.alloc(50))).status, 422);
    assert.equal((await send(key(), wave(480001))).status, 413);
    assert.equal((await send(photoKey)).status, 409);
    const firstKey = key();
    const first = await send(firstKey);
    assert.equal(first.status, 201);
    const row = (await first.json()).message;
    assert.equal(row.message, "Voice note");
    assert.equal(row.voiceMs, 1000);
    const retry = await send(firstKey);
    assert.equal(retry.status, 200);
    assert.equal((await retry.json()).message._id, row._id);
    assert.equal((await send(firstKey, wave(8000))).status, 409);
    assert.equal((await sendPhoto(firstKey)).status, 409);
    const download = who => request(path + row._id, "GET", null, tokens[who]);
    for (const who of [0, 1]) {
        const file = await download(who);
        assert.equal(file.status, 200);
        assert.equal(file.headers.get("content-type"), "audio/wav");
        assert.match(file.headers.get("cache-control"), /no-store/);
        assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);
    }
    assert.equal((await download(2)).status, 404);
    assert.equal((await request(path + row._id, "GET")).status, 401);
    assert.equal((await request("/api/messages/photos/" + row._id, "GET", null, tokens[0])).status, 404);
    const history = (await (await request("/api/messages/" + ids[0], "GET", null, tokens[1])).json()).messages;
    const entries = history.filter(m => m.clientMessageId === firstKey);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].voiceMs, 1000);
    for (const item of [row, entries[0]]) {
        assert.equal(item.voiceData, undefined);
        assert.equal(item.voiceDigest, undefined);
    }
    const filter = { sender: ids[0], clientMessageId: firstKey };
    await messages.updateOne(filter, { $set: { createdAt: new Date(Date.now() - 259210000) } });
    assert.equal((await download(1)).status, 404);
    await messages.updateOne(filter, { $set: { createdAt: new Date() } });
    const hour = Math.floor(Date.now() / 3600000);
    await messages.insertMany(Array.from({ length: 11 }, (_, i) => ({ sender: ids[0], receiver: ids[1],
        createdAt: new Date(), voice: true, voiceHour: hour, voiceSlot: i + 1, message: "Voice note" })));
    assert.equal((await send(key())).status, 429);
    assert.equal((await send(firstKey)).status, 200);
    return async function checkBlocked() {
        assert.equal((await download(0)).status, 404);
        assert.equal((await download(1)).status, 404);
        assert.equal((await send(firstKey)).status, 404);
    };
};
