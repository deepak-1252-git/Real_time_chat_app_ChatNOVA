// Run locally. Only the backend and coturn ever need the shared secret.
const { randomBytes } = require("node:crypto");
const { mkdirSync, writeFileSync } = require("node:fs");
const { isIPv4 } = require("node:net");
const { join, relative, resolve, isAbsolute, sep } = require("node:path");
const { readCallIce } = require("../config/callIce");

const restricted = [
    "0.0.0.0-0.255.255.255", "10.0.0.0-10.255.255.255", "100.64.0.0-100.127.255.255",
    "127.0.0.0-127.255.255.255", "169.254.0.0-169.254.255.255", "172.16.0.0-172.31.255.255",
    "192.0.0.0-192.0.0.255", "192.168.0.0-192.168.255.255", "198.18.0.0-198.19.255.255",
    "224.0.0.0-255.255.255.255"
];

function configureTurn(dir, ip, bind = ip) {
    if (!dir || !isIPv4(ip) || !isIPv4(bind)) {
        throw new Error("Usage: node scripts/configureTurn.cjs OUTPUT_DIRECTORY PUBLIC_IPV4 [BIND_IPV4]");
    }
    const target = resolve(dir);
    const repo = resolve(__dirname, "../..");
    const path = relative(repo, target);
    if (!isAbsolute(path) && !path.startsWith(".." + sep)) {
        throw new Error("Choose a new directory outside the project.");
    }
    const number = value => value.split(".").reduce((sum, octet) => sum * 256 + Number(octet), 0);
    if (restricted.some(range => {
        const [start, end] = range.split("-").map(number);
        return start <= number(ip) && number(ip) <= end;
    })) throw new Error("Use the public IPv4 address of your TURN host.");
    const env = {
        TURN_URLS: "turn:" + ip + ":3478?transport=udp,turn:" + ip + ":3478?transport=tcp",
        TURN_SHARED_SECRET: randomBytes(48).toString("hex"),
        CALL_ICE_POLICY: "all"
    };
    readCallIce(env);
    const config = [
        "listening-port=3478", "listening-ip=" + bind, "relay-ip=" + bind,
        ...(bind === ip ? [] : ["external-ip=" + ip + "/" + bind]),
        "min-port=49160", "max-port=49259", "realm=" + ip, "fingerprint",
        "use-auth-secret", "static-auth-secret=" + env.TURN_SHARED_SECRET,
        "no-tls", "no-dtls", "no-cli", "no-tcp-relay", "no-multicast-peers",
        "user-quota=8", "total-quota=90", "stale-nonce=600",
        ...restricted.map(range => "denied-peer-ip=" + range)
    ];
    // Never reuse an output directory or replace an existing secret by accident.
    mkdirSync(target, { mode: 0o700 });
    const write = (file, lines) => writeFileSync(join(target, file), lines.join("\n") + "\n",
        { mode: 0o600, flag: "wx" });
    write("turnserver.conf", config);
    write("render.env", Object.entries(env).map(pair => pair.join("=")));
}

if (require.main === module) {
    try {
        configureTurn(...process.argv.slice(2));
        console.log("Created private turnserver.conf and render.env files. Keep both off GitHub.");
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
module.exports = { configureTurn };
