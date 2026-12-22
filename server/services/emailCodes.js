const { randomBytes, createHash, createHmac, timingSafeEqual } = require("node:crypto");
const { sendMail, runMailWorker } = require("./accountMail");
const Ticket = require("../models/SignupTicket");
const User = require("../models/userModel");

const purposes = {
    signup: { model: Ticket, field: "", minutes: 30, action: "create your ChatNOVA account" },
    recovery: { model: User, field: "recovery", minutes: 15, action: "reset your ChatNOVA password" },
    passwordChange: { model: User, field: "passwordChange", minutes: 15, action: "change your ChatNOVA password" }
};
const digest = token => createHash("sha256").update(token).digest("hex");
const mac = (...parts) => createHmac("sha256", process.env.JWT_SECRET).update(JSON.stringify(parts)).digest();

// A mail worker can retry delivery using the random generation without storing
// a plaintext code. Both MACs are scoped to this mailbox and action.
function codeFor(purpose, email, generation) {
    const value = mac("chatnova/mail-code/v1", purpose, email, generation).readUIntBE(0, 6);
    return String(value % 1000000).padStart(6, "0");
}
const codeDigest = (purpose, email, generation, code) =>
    mac("chatnova/check-code/v1", purpose, email, generation, code);

function challenge(purpose, email, now) {
    const generation = randomBytes(24).toString("hex");
    const code = codeFor(purpose, email, generation);
    return {
        generation, codeDigest: codeDigest(purpose, email, generation, code).toString("hex"),
        expiresAt: new Date(+now + purposes[purpose].minutes * 60_000),
        attempts: 0, lastQueuedAt: now, deliverAt: now
    };
}

async function queueSignup(email) {
    const now = new Date();
    const ticket = challenge("signup", email, now);
    try {
        await Ticket.replaceOne({ _id: email, $or: [
            { expiresAt: { $lte: now } }, { lastQueuedAt: { $lte: new Date(+now - 60_000) } }
        ] }, { _id: email, ...ticket }, { upsert: true });
    } catch (err) {
        if (err.code !== 11000) throw err; // A concurrent request or an active cooldown won.
    }
}

async function queuePasswordCode(purpose, owner) {
    const { field } = purposes[purpose];
    const now = new Date();
    const user = await User.findOne(owner).select("_id email password").lean();
    if (!user) return;
    await User.updateOne({ ...owner, _id: user._id, email: user.email, password: user.password ?? null, $or: [
        { [field]: { $exists: false } }, { [field + ".expiresAt"]: { $lte: now } },
        { [field + ".lastQueuedAt"]: { $lte: new Date(+now - 60_000) } }
    ] }, { $set: { [field]: challenge(purpose, user.email, now) } });
}

async function verifyCode(purpose, owner, input) {
    if (typeof input !== "string" || !/^\d{6}$/.test(input)) return null;
    const { model, field } = purposes[purpose];
    const key = name => field ? field + "." + name : name;
    const match = { ...owner, [key("attempts")]: { $lt: 5 }, [key("codeDigest")]: { $type: "string" } };
    const row = await model.findOne({ ...match, [key("expiresAt")]: { $gt: new Date() } })
        .select(field ? "email +" + field : "generation codeDigest").lean();
    if (!row) return null;
    const ticket = field ? row[field] : row;
    const email = field ? row.email : row._id;
    const actual = codeDigest(purpose, email, ticket.generation, input);
    const expected = Buffer.from(ticket.codeDigest, "hex");
    // Check the same generation, expiry and remaining attempts again at write
    // time. Two API processes cannot both exchange the same code for a proof.
    const current = { ...match, _id: row._id, [key("generation")]: ticket.generation,
        [key("codeDigest")]: ticket.codeDigest, [key("expiresAt")]: { $gt: new Date() } };
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        await model.updateOne(current, { $inc: { [key("attempts")]: 1 } });
        return null;
    }
    const token = randomBytes(32).toString("base64url");
    const result = await model.updateOne(current, {
        $set: { [key("digest")]: digest(token) },
        $unset: { [key("codeDigest")]: 1, [key("deliverAt")]: 1 }
    });
    if (!result.modifiedCount) return null;
    return field ? { token, id: String(row._id) } : { token };
}

function startCodeMailer(purpose, config) {
    const { model, field, minutes, action } = purposes[purpose];
    const delivery = field ? field + ".deliverAt" : "deliverAt";
    const generation = field ? field + ".generation" : "generation";
    runMailWorker(purpose + " code", async () => {
        const now = new Date();
        const lease = new Date(+now + 30_000);
        const job = await model.findOneAndUpdate({ [delivery]: { $type: "date", $lte: now } },
            { $set: { [delivery]: lease } }, { sort: { [delivery]: 1 }, returnDocument: "after" })
            .select(field ? "email +" + field : "+codeDigest").lean();
        if (!job) return false;
        const ticket = field ? job[field] : job;
        const email = field ? job.email : job._id;
        const selector = { _id: job._id, [generation]: ticket.generation, [delivery]: lease };
        if (ticket.expiresAt > new Date() && ticket.codeDigest && ticket.attempts < 5) {
            const code = codeFor(purpose, email, ticket.generation);
            const subject = purpose === "signup" ? "Verify your ChatNOVA email" :
                purpose === "recovery" ? "Reset your ChatNOVA password" : "Change your ChatNOVA password";
            const instruction = "Enter this code to " + action + ".";
            const footer = "It expires " + minutes + " minutes after your request. Never share this code. If you didn’t request it, ignore this email.";
            await sendMail(config, email, subject, [instruction, code, footer].join("\n\n"),
                '<div style="max-width:440px;margin:auto;padding:24px;font:16px/1.5 Arial,sans-serif;color:#142a24">' +
                '<strong style="color:#0f7657">ChatNOVA</strong><p>' + instruction + '</p>' +
                '<div style="padding:16px;text-align:center;background:#eef8f4;border-radius:12px;font-size:32px;letter-spacing:6px;font-weight:bold">' +
                code + '</div><p style="font-size:14px">' + footer + '</p></div>');
        }
        await model.updateOne(selector, { $unset: { [delivery]: 1 } });
        return true;
    });
}

function sendProof(res, proof) {
    res.set("Cache-Control", "no-store");
    if (proof) return res.json(proof);
    return res.status(400).json({ message: "That code is incorrect, expired or already used. After five incorrect attempts, request a new code." });
}

module.exports = { queueSignup, queuePasswordCode, verifyCode, sendProof, digest, startCodeMailer };
