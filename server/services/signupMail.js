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
    const ticket = {
        _id: email, generation: randomBytes(24).toString("hex"), expiresAt: new Date(+now + LIFETIME),
        lastQueuedAt: now, deliverAt: now
    };
    ticket.digest = digest(tokenFor(ticket));
    try {
        await Ticket.replaceOne({ _id: email, expiresAt: { $lte: now } }, ticket, { upsert: true });
    } catch (err) {
        if (err.code !== 11000) throw err; // Active ticket within its resend cooldown.
    }
}

async function deliver(ticket, config) {
    const params = new URLSearchParams({
        email: ticket._id,
        token: tokenFor(ticket)
    });

    const link = `${config.signupOrigin}/verify-email#${params}`;
 
    const buttonLink = link.replace(/&/g, "&amp;");

    const subject = "Verify your email to join ChatNOVA";

    const text = [
        "Welcome to ChatNOVA!",
        "Verify your email to choose your username and password.",
        link,
        "Your link expires 30 minutes after your first signup request.",
        "If you didn’t request a ChatNOVA account, you can ignore this email."
    ].join("\n\n");

    const html = `<!doctype html>
                    <html lang="en">
                    <head>
                        <meta charset="utf-8">
                        <meta name="viewport" content="width=device-width, initial-scale=1">
                        <title>Verify your email to join ChatNOVA</title>
                    </head>
                    <body style="margin:0; background:#f3f5fa; font-family:Arial,Helvetica,sans-serif; color:#182136;">
                        <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
                            style="background:#f3f5fa;">
                            <tr>
                                <td align="center" style="padding:32px 12px;">
                                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
                                        style="max-width:480px; background:#ffffff; border:1px solid #dce1eb;
                                                border-radius:16px;">
                                        <tr>
                                            <td style="padding:26px 28px 20px; border-bottom:1px solid #e6e9f1;">
                                                <span style="font-size:22px; font-weight:700; color:#222947;">Chat<span
                                                    style="color:#5146ba;">NOVA</span></span>
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style="padding:28px;">
                                                <h1 style="margin:0 0 12px; font-size:26px; line-height:1.25;">
                                                    Verify your email
                                                </h1>
                                                <p style="margin:0 0 24px; font-size:16px; line-height:1.6; color:#414b60;">
                                                    Welcome to ChatNOVA! Confirm your email address to choose
                                                    your username and password.
                                                </p>

                                                <table role="presentation" cellspacing="0" cellpadding="0">
                                                    <tr>
                                                        <td bgcolor="#493ead" style="border-radius:8px;">
                                                            <a href="${buttonLink}"
                                                            style="display:inline-block; padding:14px 24px;
                                                                    border:1px solid #493ead; border-radius:8px;
                                                                    color:#ffffff; font-size:16px; font-weight:700;
                                                                    line-height:20px; text-decoration:none;">
                                                                Complete my signup
                                                            </a>
                                                        </td>
                                                    </tr>
                                                </table>

                                                <p style="margin:20px 0 0; font-size:14px; line-height:1.6; color:#526078;">
                                                    This link expires <strong>30 minutes after your first signup request.</strong>
                                                </p>
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style="padding:18px 28px; border-top:1px solid #e6e9f1;
                                                    font-size:13px; line-height:1.6; color:#59657a;">
                                                If you didn’t request a ChatNOVA account, you can ignore this email.
                                            </td>
                                        </tr>
                                    </table>
                                </td>
                            </tr>
                        </table>
                    </body>
                    </html>`;

    await sendMail(config, ticket._id, subject, text, html);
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
