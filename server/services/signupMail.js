const { sendMail, runMailWorker } = require("./accountMail");
const { createHmac, createHash, randomBytes } = require("node:crypto");
const Ticket = require("../models/SignupTicket");
const LIFETIME = 30 * 60_000;
const digest = token => createHash("sha256").update(token).digest("hex");
function tokenFor(ticket) {
    return createHmac("sha256", process.env.JWT_SECRET)
        .update(JSON.stringify(["chatnova/signup/v1", ticket._id, ticket.generation])).digest("base64url");
}

async function queueSignup(email) {
    const now = new Date();
    const ready = new Date(Date.now() - 60_000);
    const active = await Ticket.updateOne({ _id: email, expiresAt: { $gt: now }, lastQueuedAt: { $lte: ready } },
        { $set: { lastQueuedAt: now, deliverAt: now } });
    if (active.matchedCount) return;
    const ticket = { _id: email, generation: randomBytes(24).toString("hex"), expiresAt: new Date(+now + LIFETIME),
        lastQueuedAt: now, deliverAt: now };
    ticket.digest = digest(tokenFor(ticket));
    try {
        await Ticket.replaceOne({ _id: email, expiresAt: { $lte: now } }, ticket, { upsert: true });
    } catch (err) {
        if (err.code !== 11000) throw err; // Active ticket within its resend cooldown.
    }
}

async function deliver(ticket, config) {
    const link = config.signupOrigin + "/verify-email#" + new URLSearchParams({ email: ticket._id, token: tokenFor(ticket) });
    const subject = "Finish creating your ChatNOVA account";
    const text = "Open this link to choose your username and password. The link expires 30 minutes after your first request.\n\n" +
        link + "\n\nIf you did not request a ChatNOVA account, you can ignore this message.";
    await sendMail(config, ticket._id, subject, text);
}

function startSignupMailer(config) {
    runMailWorker("signup", async () => {
        const now = new Date();
        const lease = new Date(+now + 30_000);
        const job = await Ticket.findOneAndUpdate({ deliverAt: { $type: "date", $lte: now }, expiresAt: { $gt: now } },
            { $set: { deliverAt: lease } }, { sort: { deliverAt: 1 }, returnDocument: "after" }).lean();
        if (!job) return false;
        await deliver(job, config);
        await Ticket.updateOne({ _id: job._id, generation: job.generation, deliverAt: lease }, { $unset: { deliverAt: 1 } });
        return true;
    });
}
module.exports = { queueSignup, startSignupMailer, digest };
