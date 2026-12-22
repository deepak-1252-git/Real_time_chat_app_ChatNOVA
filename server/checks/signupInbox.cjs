// Local-only HTTP mail capture for integration tests.
const http = require("node:http");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const assert = require("node:assert/strict");
async function openInbox() {
    const messages = [];
    let failNext = false;
    let failed = 0;
    const server = http.createServer(async (req, res) => {
        if (req.url !== "/api/v1/send" || req.method !== "POST") { res.writeHead(404).end(); return; }
        let data = "";
        for await (const chunk of req) data += chunk;
        if (failNext) { failNext = false; failed++; res.writeHead(503).end(); return; }
        messages.push(JSON.parse(data));
        res.writeHead(200).end("{}");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return { port: server.address().port, messages, failOnce: () => { failNext = true; }, failed: () => failed, close: () => server.close(),
        async wait(email, offset = 0) {
            for (let i = 0; i < 100; i++) {
                const mail = messages.slice(offset).find(m => m.To[0].Email === email && /^\d{6}$/m.test(m.Text));
                if (mail) {
                    assert.doesNotMatch(mail.Text + mail.HTML, /https?:\/\//);
                    const code = mail.Text.match(/^\d{6}$/m)[0];
                    assert.ok(mail.HTML.includes(code));
                    return code;
                }
                await delay(75);
            }
            assert.fail("Verification email did not arrive");
        } };
}
module.exports = openInbox;
