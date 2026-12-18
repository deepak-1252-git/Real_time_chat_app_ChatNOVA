const { createHash, createHmac, randomBytes } = require("node:crypto");
const User = require("../models/userModel");
const { sendMail, runMailWorker } = require("./accountMail");
const lifetime = 15 * 60_000;

const digest = value => createHash("sha256").update(value).digest("hex");
function tokenFor(id, generation) {
    return createHmac("sha256", process.env.JWT_SECRET).update(JSON.stringify(["account-reset/v1", String(id), generation])).digest("base64url");
}

async function queueRecovery(email) {
    const now = new Date();
    const eligible = { email, emailVerifiedAt: { $type: "date" } };
    const user = await User.findOne(eligible).select("_id password").lean();
    if (!user) return;
    const owner = { ...eligible, _id: user._id, password: user.password ?? null };
    const generation = randomBytes(24).toString("hex");
    const created = await User.updateOne({ ...owner, $or: [
        { recovery: { $exists: false } }, { "recovery.expiresAt": { $lte: now } }
    ] }, { $set: { recovery: { generation, digest: digest(tokenFor(user._id, generation)),
        expiresAt: new Date(+now + lifetime), lastQueuedAt: now, deliverAt: now } } });
    if (created.modifiedCount) return;
    await User.updateOne({ ...owner, "recovery.expiresAt": { $gt: now }, "recovery.lastQueuedAt": { $lte: new Date(+now - 60_000) } },
        { $set: { "recovery.lastQueuedAt": now, "recovery.deliverAt": now } });
}

function startRecoveryMail(config) {
    runMailWorker("reset link", async () => {
        const now = new Date();
        const lease = new Date(+now + 30_000);
        const job = await User.findOneAndUpdate({ "recovery.deliverAt": { $lte: now } },
            { $set: { "recovery.deliverAt": lease } }, { returnDocument: "after", sort: { "recovery.deliverAt": 1 } }).select("email +recovery").lean();
        if (!job) return false;
        if (job.recovery.expiresAt <= new Date()) {
            await User.updateOne({ _id: job._id, "recovery.generation": job.recovery.generation },
                { $unset: { recovery: 1 } });
            return true;
        }
        const link = config.signupOrigin + "/reset-password#" + new URLSearchParams({
            id: String(job._id), token: tokenFor(job._id, job.recovery.generation)
        });
        await sendMail(config, job.email, "Reset your ChatNOVA password",
            "Choose a new password using this link within 15 minutes of your first request.\n\n" + link +
            "\n\nIf you did not request this, you can ignore this email.");
        await User.updateOne({ _id: job._id, "recovery.generation": job.recovery.generation, "recovery.deliverAt": lease },
            { $unset: { "recovery.deliverAt": 1 } });
        return true;
    });
    runMailWorker("reset notice", async () => {
        const lease = new Date(Date.now() + 30_000);
        const job = await User.findOneAndUpdate({ resetNoticeAt: { $lte: new Date() } }, { $set: { resetNoticeAt: lease } },
            { sort: { resetNoticeAt: 1 } }).select("email").lean();
        if (!job) return false;
        await sendMail(config, job.email, "Your ChatNOVA password was reset",
            "Your password was reset and your previous sessions ended. If you did not make this change, secure your mailbox and use Forgot password again.");
        await User.updateOne({ _id: job._id, resetNoticeAt: lease }, { $unset: { resetNoticeAt: 1 } });
        return true;
    });
}
module.exports = { queueRecovery, digest, startRecoveryMail };
