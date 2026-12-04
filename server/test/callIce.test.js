const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { readCallIce, issueCallIce } = require("../config/callIce");
const secret = "fixture-secret-never-use-in-production";
const relay = { TURN_SHARED_SECRET: secret, TURN_URLS: "turn:relay.example:3478?transport=udp,turns:relay.example:5349?transport=tcp" };

test("existing installs keep direct ICE; forced relay requires complete settings", () => {
    const old = issueCallIce(readCallIce({}), "a");
    assert.equal(old.configuration.iceTransportPolicy, "all");
    assert.equal(old.configuration.iceServers.length, 1);
    assert.equal(old.validForSeconds, null);
    for (const env of [{CALL_ICE_POLICY:"relay"}, {TURN_SHARED_SECRET:secret},
        {TURN_URLS:relay.TURN_URLS}, {...relay,CALL_ICE_POLICY:"unknown"}]) assert.throws(() => readCallIce(env));
});
test("TURN config rejects embedded credentials, invalid ports, paths and incompatible transports", () => {
    for (const url of ["https://relay.test", "turn:user:password@relay.test", "turn:host/path",
        "turns:example.com?transport=udp", "turn:host:65536", "turn:host:0", "turn:host,", "turn:[aaaa]"]) {
        assert.throws(() => readCallIce({...relay, TURN_URLS:url}));
    }
    assert.ok(readCallIce({...relay,TURN_URLS:"turn:[2001:db8::1]:3478"}));
});
test("time-limited coturn credentials use the issued username and secret only on the server", () => {
    const config = readCallIce({...relay,CALL_ICE_POLICY:"relay"});
    const time = 1800000000000;
    const response = issueCallIce(config, "alice", time);
    assert.equal(response.configuration.iceServers.length, 1);
    const server = response.configuration.iceServers[0];
    assert.deepEqual(server.urls, relay.TURN_URLS.split(","));
    assert.match(server.username, /^1800003600:[a-f\d]{32}$/);
    assert.equal(response.validForSeconds, 3600);
    assert.equal(issueCallIce(config,"alice",time+59999).validForSeconds, 3541);
    assert.equal(server.credential, createHmac("sha1",secret).update(server.username).digest("base64"));
    assert.ok(!JSON.stringify(response).includes(secret));
    assert.notEqual(server.username, issueCallIce(config,"bob",time).configuration.iceServers[0].username);
    assert.notEqual(server.credential, issueCallIce(config,"alice",time+60000).configuration.iceServers[0].credential);
});
