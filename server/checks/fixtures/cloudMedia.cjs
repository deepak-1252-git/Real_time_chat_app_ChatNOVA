// Isolated local database and provider double. Never contacts a Cloudinary account.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID, randomBytes } = require("node:crypto");
const { Writable } = require("node:stream");
const express = require("express");
const mongoose = require("mongoose");
const sharp = require("sharp");
const bcrypt = require("bcryptjs");
const wave = require("./voice.cjs");

test("authenticated media with disposable MongoDB and an isolated Cloudinary double", async t => {
    const port = process.env.CHATNOVA_TEST_MONGO_PORT || "27017";
    assert.match(port, /^\d{1,5}$/);
    const secret = () => randomBytes(32).toString("hex");
    Object.assign(process.env, {
        JWT_SECRET: secret(), MEDIA_CRON_SECRET: secret(), MEDIA_STORAGE: "cloudinary",
        CLOUDINARY_CLOUD_NAME: "fixture", CLOUDINARY_API_KEY: "test", CLOUDINARY_API_SECRET: secret()
    });
    delete process.env.CLOUDINARY_URL;
    await mongoose.connect("mongodb://127.0.0.1:" + port + "/chatnova_media_test_" + randomBytes(10).toString("hex"),
        { serverSelectionTimeoutMS: 3000 });
    const db = mongoose.connection.db;
    let server;
    const fetchReal = global.fetch;
    t.after(async () => {
        global.fetch = fetchReal;
        server?.close();
        try { await db.dropDatabase(); } finally { await mongoose.disconnect(); }
    });
    const sdk = require("../../config/cloudinary");
    const Asset = require("../../models/MediaAsset");
    const Post = require("../../models/Post");
    const Story = require("../../models/Story");
    const Message = require("../../models/Message");
    const Report = require("../../models/MessageReport");
    const cloud = require("../../services/cloudMedia");
    const { issueDeviceSession } = require("../../services/deviceSessions");
    const { cleanup } = require("../../services/mediaCleanup");
    const backfill = require("../../scripts/backfillMedia.cjs");
    await Promise.all([Asset, Post, Story, Message, Report].map(m => m.init()));
    const files = new Map();
    let failDestroy = false, corrupt = false, downloads = 0;
    const store = (publicId, reservation, bytes, voice = false) => {
        const info = {
            public_id: publicId, type: "authenticated", context: { custom: { reservation } },
            resource_type: voice ? "video" : "image", bytes: bytes.length, format: voice ? "wav" : "jpg",
            width: 120, height: 90
        };
        files.set(publicId, { info, bytes });
        return info;
    };
    sdk.api.resource = async (id, options) => {
        assert.equal(options.type, "authenticated");
        if (!files.has(id)) throw Object.assign(new Error("Missing fixture"), { http_code: 404 });
        return files.get(id).info;
    };
    global.fetch = async (target, options) => {
        const url = new URL(target);
        const query = url.searchParams;
        assert.equal(url.hostname, "api.cloudinary.com");
        if (url.pathname.endsWith("/upload")) {
            const form = options.body;
            const { file, signature, api_key, ...fields } = Object.fromEntries(form.entries());
            assert.equal(api_key, "test");
            assert.equal(signature, sdk.utils.api_sign_request(fields, process.env.CLOUDINARY_API_SECRET, "sha256"));
            const uploaded = store(fields.public_id, fields.context.split("=")[1],
                Buffer.from(await file.arrayBuffer()), url.pathname.includes("/video/"));
            return Response.json(uploaded);
        }
        assert.equal(query.get("type"), "authenticated");
        assert.ok(query.get("signature"));
        assert.ok(Number(query.get("expires_at")) <= Date.now() / 1000 + 60);
        const file = files.get(query.get("public_id"));
        assert.ok(url.pathname.endsWith("/" + file.info.resource_type + "/download"));
        downloads++;
        return new Response(corrupt ? Buffer.alloc(file.bytes.length) : file.bytes);
    };
    sdk.uploader.destroy = async (id, opts) => {
        assert.equal(opts.type, "authenticated"); assert.equal(opts.invalidate, true);
        if (failDestroy) throw Error("simulated outage");
        if (files.get(id)?.info.resource_type !== opts.resource_type) return { result: "not found" };
        files.delete(id);
        return { result: "ok" };
    };
    sdk.uploader.upload_stream = (opts, done) => new Writable({
        write(bytes, _enc, next) {
            done(null, store(opts.public_id, opts.context.reservation, bytes)); next();
        }
    });
    const app = express();
    app.use(express.json());
    for (const [prefix, router] of Object.entries({
        media: "media", groups: "groupRoutes", messages: "messageRoutes", "v1/posts": "posts",
        "v1/stories": "stories", safety: "safetyRoutes", users: "userRoutes"
    })) {
        app.use("/api/" + prefix, require("../../routes/" + router));
    }
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api/";
    const password = secret();
    const hash = await bcrypt.hash(password, 5);
    const ids = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
    await db.collection("users").insertMany(ids.map((_id, i) => ({
        _id, username: "Media" + i,
        email: "media" + i + "@example.test", password: hash, authVersion: 0
    })));
    const tokens = await Promise.all(ids.map(id => issueDeviceSession(id, "test")));
    const edge = { requester: ids[0], recipient: ids[1], status: "accepted", pairKey: ids.slice(0, 2).map(String).sort().join("_") };
    const links = db.collection("connections");
    await links.insertOne(edge);
    const api = (who, path, body, method = body ? "POST" : "GET") => fetchReal(base + path, {
        method, headers: { Authorization: "Bearer " + (tokens[who] || who), "Content-Type": "application/json" },
        body: body && JSON.stringify(body)
    });
    const jpeg = await sharp({ create: { width: 120, height: 90, channels: 3, background: "#307c54" } }).jpeg().toBuffer();
    const portrait = await sharp(jpeg).resize(90, 160).jpeg().toBuffer();
    const postPhoto = await sharp(jpeg).resize(120, 150).jpeg().toBuffer();
    const key = () => Date.now() + "." + randomUUID();
    const sign = (kind, data = jpeg, peer = String(ids[1])) => ({
        kind, key: kind === "post" ? randomUUID() : key(),
        bytes: data.length, digest: cloud.digest(data), peer
    });
    async function upload(kind, bytes = kind === "story" ? portrait : kind === "post" ? postPhoto : jpeg) {
        const input = sign(kind, bytes);
        const response = await api(0, "media/sign", input);
        assert.equal(response.status, 200);
        const ticket = await response.json();
        const { signature, api_key, ...fields } = ticket.fields;
        assert.equal(api_key, "test"); assert.equal(fields.type, "authenticated"); assert.equal(fields.overwrite, "false");
        assert.equal(signature, sdk.utils.api_sign_request(fields, process.env.CLOUDINARY_API_SECRET, "sha256"));
        assert.equal(fields.context, "reservation=" + ticket.assetId);
        const info = store(fields.public_id, ticket.assetId, bytes, kind === "voice");
        if (bytes === portrait) Object.assign(info, { width: 90, height: 160 });
        if (bytes === postPhoto) Object.assign(info, { width: 120, height: 150 });
        const social = kind === "post" || kind === "story";
        const root = social ? (kind === "story" ? "v1/stories/" : "v1/posts/") : "messages/" + (kind === "voice" ? "voice/" : "photos/");
        const body = {
            assetId: ticket.assetId, ...(social && {
                caption: "Test", alt: "Forest",
                audience: kind === "post" ? "everyone" : "connections"
            })
        };
        const path = root + (social ? "" : ids[1] + "/") + input.key;
        return { input, ticket, info, body, root, path, publish: () => api(0, path, body) };
    }
    await t.test("smoke command checks upload, original bytes, destroy and a final missing-resource response", async () => {
        await require("../../scripts/checkCloudMedia.cjs")();
        assert.equal(await Asset.countDocuments(), 0);
        assert.equal(files.size, 0);
    });
    let photo, voice, post, story;
    await t.test("signing checks authentication, peer authorization, input size and cron credentials", async () => {
        assert.equal((await api("bad", "media/sign", sign("photo"))).status, 401);
        assert.equal((await api(0, "media/sign", sign("photo", jpeg, String(ids[2])))).status, 404);
        assert.equal((await api(0, "media/sign", { ...sign("post"), bytes: 10000001 })).status, 413);
        assert.equal((await api(0, "media/cleanup", {})).status, 403);
        assert.equal((await api(process.env.MEDIA_CRON_SECRET, "media/cleanup", {})).status, 200);
        assert.equal((await api(0, "v1/posts/" + randomUUID(), { assetId: "bad", caption: "", alt: "x", audience: "everyone" })).status, 404);
    });
    await t.test("verify owner, digest, provider format and resolution before publishing a DM", async () => {
        photo = await upload("photo");
        const { info, publish, ticket, path } = photo;
        assert.equal((await api(1, path.replace(String(ids[1]), String(ids[0])), photo.body)).status, 404);
        for (const [field, bad] of [["width", 300000], ["bytes", 500], ["format", "svg"], ["type", "upload"],
        ["context", { custom: { reservation: "other" } }]]) {
            const saved = info[field]; info[field] = bad;
            assert.equal((await publish()).status, 422);
            info[field] = saved;
        }
        corrupt = true;
        assert.equal((await publish()).status, 422);
        corrupt = false;
        assert.equal(await Message.countDocuments(), 0);
        const sent = await publish();
        assert.equal(sent.status, 201);
        photo.id = (await sent.json()).message._id;
        assert.equal((await publish()).status, 200);
        assert.equal((await (await api(0, "media/sign", photo.input)).json()).action, "confirmed");
        const row = await Message.findById(photo.id).select("+photoData +mediaAsset");
        assert.equal(String(row.mediaAsset), ticket.assetId); assert.equal(row.photoData, undefined);
        const bytes = await api(1, photo.root + photo.id);
        assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), jpeg);
        const prior = downloads;
        assert.equal((await api(2, photo.root + photo.id)).status, 404);
        assert.equal(downloads, prior);
    });
    await t.test("transparent stickers are signed and delivered only to chat participants", async () => {
        const data = await sharp(jpeg).ensureAlpha(.5).png().toBuffer();
        const custom = await upload("photo", data);
        custom.info.format = "png";
        const result = await api(0, custom.path + "?sticker=1", custom.body);
        assert.equal(result.status, 201);
        const { message } = await result.json();
        assert.equal(message.message, "Sticker");
        const image = await api(1, custom.root + message._id);
        assert.equal(image.headers.get("content-type"), "image/png");
        assert.deepEqual(Buffer.from(await image.arrayBuffer()), data);
        assert.equal((await api(2, custom.root + message._id)).status, 404);
    });
    await t.test("verified WAV duration, preview state and evidence independent of parent TTL", async () => {
        voice = await upload("voice", wave());
        const result = await voice.publish();
        assert.equal(result.status, 201);
        const data = (await result.json()).message;
        voice.id = data._id;
        assert.equal(data.voiceMs, 1000);
        const inbox = await (await api(1, "messages/unread")).json();
        assert.equal(inbox.lastMessages[ids[0]].voiceMs, 1000);
        const report = await api(1, "safety/messages/" + voice.id + "/reports", { reason: "spam" });
        assert.equal(report.status, 201);
        await Message.deleteOne({ _id: voice.id });
        await Asset.updateOne({ refId: voice.id }, { $set: { nextCheck: new Date(0) } });
        await cleanup();
        assert.ok(!files.has(voice.info.public_id));
        assert.deepEqual(Buffer.from((await Report.findById(voice.id).select("+voiceEvidence")).voiceEvidence), wave());
    });
    await t.test("story API enforces connections, portrait photos and the word limit before publishing", async () => {
        const wide = await upload("story", jpeg);
        assert.equal((await wide.publish()).status, 422);
        const draft = await upload("story");
        const base = { assetId: draft.ticket.assetId };
        const twenty = Array(20).fill("दिन").join("  ");
        for (const fields of [{ caption: twenty + "\n🌙" }, { caption: ["bad"] }, { audience: "everyone" }, { commentsEnabled: "true" }]) {
            assert.equal((await api(0, draft.path, { ...base, ...fields })).status, 400);
        }
        assert.equal(await Story.countDocuments({ requestId: draft.input.key }), 0);
        const valid = { ...base, caption: twenty };
        const response = await api(0, draft.path, valid);
        assert.equal(response.status, 201);
        const { id } = await response.json();
        const record = await Story.findById(id);
        assert.equal(record.alt, "Story by Media0");
        assert.equal(record.caption, twenty);
        assert.equal(record.audience, "connections");
        assert.deepEqual(await (await api(0, draft.path, { ...valid, alt: "Forged" })).json(), { id });
        assert.equal((await api(0, draft.path, { ...base, caption: "changed" })).status, 409);
        assert.equal((await api(0, "v1/stories/" + id, null, "DELETE")).status, 204);
        await cleanup();
    });
    await t.test("new posts require a 4:5 upload and reject wide photos before publication", async () => {
        const wide = await upload("post", jpeg);
        assert.equal((await wide.publish()).status, 422);
        assert.equal(await Post.countDocuments({ requestId: wide.input.key }), 0);
    });
    await t.test("story visibility, post reports and retrying failed Cloudinary destruction", async () => {
        post = await upload("post"); story = await upload("story");
        for (const item of [story, post]) {
            const created = await item.publish();
            assert.equal(created.status, 201);
            item.id = (await created.json()).id;
            assert.equal((await item.publish()).status, 200);
            const data = await api(1, item.root + item.id + "/photo");
            assert.deepEqual(Buffer.from(await data.arrayBuffer()), item === story ? portrait : postPhoto);
            const body = await (await api(1, item.root + item.id)).text();
            assert.ok(!body.includes("mediaAsset") && !body.includes("publicId"));
        }
        assert.equal((await api(2, story.root + story.id + "/photo")).status, 404);
        const receipt = await api(1, post.root + post.id + "/reports", { reason: "spam" });
        assert.equal(receipt.status, 201);
        const deleted = await api(0, post.root + post.id, null, "DELETE");
        assert.equal(deleted.status, 204);
        assert.equal((await api(0, post.root + post.id + "/photo")).status, 404);
        failDestroy = true;
        assert.equal((await cleanup()).retry, 1);
        failDestroy = false;
        await Asset.updateOne({ refId: post.id }, { $set: { nextCheck: new Date(0), issuedAt: new Date(0) } });
        await cleanup();
        assert.equal(await Asset.countDocuments({ refId: post.id }), 0);
        assert.ok(!files.has(post.info.public_id));
        const copy = await Report.findOne({ reportedPost: post.id }).select("+photoEvidence");
        assert.deepEqual(Buffer.from(copy.photoEvidence), postPhoto);
        assert.equal((await api(0, story.root + story.id, null, "DELETE")).status, 204);
        await cleanup();
        assert.ok(!files.has(story.info.public_id));
    });
    await t.test("backfill dry run, failed verification and safe retry preserve a restricted post", async () => {
        const old = await Post.create({ author: ids[0], hour: 1, slot: 1, requestId: randomUUID(), photo: jpeg, audience: "self" });
        assert.equal((await backfill()).scanned, 1);
        corrupt = true;
        assert.equal((await backfill({ apply: true })).failed, 1);
        assert.deepEqual(Buffer.from((await Post.findById(old.id).select("+photo")).photo), jpeg);
        corrupt = false;
        assert.equal((await backfill({ apply: true })).migrated, 1);
        const updated = await Post.findById(old.id).select("+mediaAsset +photo");
        assert.equal(updated.photo, undefined); assert.ok(updated.mediaAsset);
        assert.equal((await api(1, "v1/posts/" + old.id + "/photo")).status, 404);
        assert.equal((await api(0, "v1/posts/" + old.id + "/photo")).status, 200);
        assert.equal((await backfill()).scanned, 0);
    });
    await t.test("expiry before TTL, live audits and crash recovery protect only linked assets", async () => {
        // Simulate a worker stopping after the message insert but before queue activation.
        await Asset.updateOne({ refId: photo.id }, { $set: { state: "pending", nextCheck: new Date(0) } });
        const recovery = await cleanup();
        assert.ok(recovery.kept > 0);
        const active = await Asset.findById(photo.ticket.assetId);
        assert.equal(active.state, "live");
        const msg = await Message.findById(photo.id);
        assert.equal(+active.deleteAfter, +msg.createdAt + 259200000);
        await Asset.updateOne({ refId: photo.id }, { $set: { nextCheck: new Date(0) } });
        assert.ok((await cleanup()).kept > 0);
        assert.ok(files.has(photo.info.public_id));
        const expiring = await upload("story");
        const published = await expiring.publish();
        assert.equal(published.status, 201);
        const { id } = await published.json();
        await Story.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { expiresAt: new Date(0) } });
        await Asset.updateOne({ refId: id }, { $set: { deleteAfter: new Date(0), nextCheck: new Date(0) } });
        assert.equal((await api(0, expiring.root + id + "/photo")).status, 404);
        await cleanup();
        assert.ok(!files.has(expiring.info.public_id));
        const indexes = await Asset.collection.indexes();
        assert.ok(indexes.every(index => index.expireAfterSeconds === undefined));
    });
    await t.test("signed icons require the group owner and are revoked on replacement", async () => {
        const group = (await (await api(0, "groups", { name: "Owners" })).json()).id;
        const path = "groups/" + group;
        const bytes = await sharp(jpeg).resize(120, 120).jpeg().toBuffer();
        const input = { ...sign("icon", bytes), key: randomUUID(), peer: undefined, group, membership: group };
        assert.equal((await api(1, "media/sign", input)).status, 404);
        const ticket = await (await api(0, "media/sign", input)).json();
        assert.ok(ticket.assetId);
        Object.assign(store(ticket.fields.public_id, ticket.assetId, bytes), { width: 120, height: 120 });
        const body = { icon: { assetId: ticket.assetId, key: input.key } };
        assert.equal((await api(1, path, body, "PATCH")).status, 404);
        assert.equal((await api(0, path, body, "PATCH")).status, 204);
        const read = path + "/icon/" + ticket.assetId;
        assert.equal((await api(1, read)).status, 404);
        await Asset.updateOne({ _id: ticket.assetId }, { $set: { nextCheck: new Date(0) } });
        await cleanup();
        assert.deepEqual(Buffer.from(await (await api(0, read)).arrayBuffer()), bytes);
        assert.equal((await api(0, path, { icon: null }, "PATCH")).status, 204);
        assert.equal((await api(0, read)).status, 404);
        await cleanup();
        assert.ok(!files.has(ticket.fields.public_id));
        await api(0, path, undefined, "DELETE");
    });
    await t.test("signed group photos are tied to the group and survive a live asset sweep", async () => {
        const group = (await (await api(0, "groups", { name: "Photos" })).json()).id;
        const input = { ...sign("photo"), peer: undefined, group, membership: group };
        assert.equal((await api(2, "media/sign", input)).status, 404);
        const ticket = await (await api(0, "media/sign", input)).json();
        assert.ok(ticket.assetId);
        store(ticket.fields.public_id, ticket.assetId, jpeg);
        const body = { assetId: ticket.assetId };
        assert.equal((await api(0, "messages/photos/" + ids[1] + "/" + input.key, body)).status, 404);
        const path = "groups/" + group + "/messages/";
        const result = await api(0, path + "attachments/photo/" + group + "/" + input.key, body);
        assert.equal(result.status, 201);
        const id = (await result.json()).id;
        await Asset.updateOne({ _id: ticket.assetId }, { $set: { nextCheck: new Date(0) } });
        await cleanup();
        assert.equal((await api(1, path + id + "/attachment")).status, 404);
        assert.deepEqual(Buffer.from(await (await api(0, path + id + "/attachment")).arrayBuffer()), jpeg);
        assert.equal((await api(0, path + "delete", { membership: group, ids: [id] })).status, 204);
        await cleanup();
        assert.ok(!files.has(ticket.fields.public_id));
        await api(0, "groups/" + group, undefined, "DELETE");
    });
    await t.test("the signed DM reservation budget holds across duplicate requests", async () => {
        const item = sign("photo", jpeg, String(ids[0]));
        const pair = await Promise.all([api(1, "media/sign", item), api(1, "media/sign", item)]);
        const replies = await Promise.all(pair.map(r => r.json()));
        assert.ok(replies[0].assetId);
        assert.equal(replies[0].assetId, replies[1].assetId);
        const hour = Math.floor(Date.now() / 3600000);
        for (let n = 1; n < 12; n++) {
            assert.equal((await api(1, "media/sign", sign("photo", jpeg, String(ids[0])))).status, 200);
        }
        if (hour === Math.floor(Date.now() / 3600000)) {
            assert.equal((await api(1, "media/sign", sign("photo", jpeg, String(ids[0])))).status, 429);
        }
    });
    await t.test("removing a connection revokes reads and in-flight uploads, orphans are cleaned", async () => {
        const pending = await upload("photo");
        await links.deleteOne({ _id: edge._id });
        const before = downloads;
        assert.equal((await api(1, photo.root + photo.id)).status, 404);
        assert.equal((await pending.publish()).status, 404);
        assert.equal(downloads, before);
        await Asset.updateOne({ _id: pending.ticket.assetId }, { $set: { issuedAt: new Date(0), nextCheck: new Date(0) } });
        await cleanup();
        assert.ok(!files.has(pending.info.public_id));
        assert.ok(await Asset.exists({ refId: photo.id }));
    });
    await t.test("hourly reservation cap, account cleanup and early tombstone recheck", async () => {
        for (let i = 0; i < 6; i++) {
            const res = await api(2, "media/sign", sign("post"));
            assert.equal(res.status, 200);
        }
        assert.equal((await api(2, "media/sign", sign("post"))).status, 429);
        assert.equal((await api(0, "users/me", { password }, "DELETE")).status, 200);
        await cleanup();
        assert.equal(await Asset.countDocuments({ owner: ids[0], state: { $ne: "deleting" } }), 0);
        assert.ok(!files.has(photo.info.public_id));
        store(photo.info.public_id, photo.ticket.assetId, jpeg);
        await Asset.updateMany({ owner: ids[0] }, { $set: { issuedAt: new Date(0), nextCheck: new Date(0) } });
        await cleanup();
        assert.equal(await Asset.countDocuments({ owner: ids[0] }), 0);
        assert.equal(files.size, 0);
    });
});
