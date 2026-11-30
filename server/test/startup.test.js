const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");
const path = require("node:path");

test("an unavailable database prevents the HTTP service from starting", { timeout: 10000 }, async (t) => {
    // A local TCP endpoint accepts connections but never completes a MongoDB handshake.
    const connections = new Set();
    const unavailableDatabase = net.createServer((socket) => {
        connections.add(socket);
        socket.on("error", () => {});
        socket.on("close", () => connections.delete(socket));
    });
    unavailableDatabase.listen(0, "127.0.0.1");
    await once(unavailableDatabase, "listening");
    t.after(() => {
        for (const socket of connections) socket.destroy();
        unavailableDatabase.close();
    });

    const dbPort = unavailableDatabase.address().port;
    const child = spawn(process.execPath, ["server.js"], {
        cwd: path.resolve(__dirname, ".."),
        env: { ...process.env, NODE_ENV: "test", PORT: String(dbPort), FRONTEND_URL: "http://localhost:5173",
            JWT_SECRET: "a".repeat(40), MONGO_URI: `mongodb://127.0.0.1:${dbPort}/test?serverSelectionTimeoutMS=400` },
        stdio: ["ignore", "pipe", "pipe"]
    });
    t.after(() => { if (child.exitCode === null) child.kill(); });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    const [code] = await once(child, "close");
    assert.equal(code, 1);
    assert.match(output, /Startup failed/);
    assert.doesNotMatch(output, /Server listening|EADDRINUSE|mongodb:\/\//);
});
