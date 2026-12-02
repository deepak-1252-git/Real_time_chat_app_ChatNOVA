// Messages on this error type are built exclusively from local labels and safe transport metadata.
class MailDeliveryError extends Error {}

async function sendMail(config, email, subject, text) {
    const headers = { "Content-Type": "application/json" };
    let url, body;
    if (config.mail.production) {
        url = "https://api.resend.com/emails";
        headers.Authorization = "Bearer " + process.env.RESEND_API_KEY;
        body = { from: process.env.MAIL_FROM, to: [email], subject, text };
    } else {
        url = "http://127.0.0.1:" + config.mail.port + "/api/v1/send";
        body = { From: { Email: "chatnova@localhost.test" }, To: [{ Email: email }], Subject: subject, Text: text };
    }
    const provider = config.mail.production ? "Resend" : "Mailpit (127.0.0.1:" + config.mail.port + ")";
    let res;
    try {
        res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    } catch (error) {
        const code = error.cause?.code;
        const knownCodes = ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EAI_AGAIN"];
        const reason = error.name === "TimeoutError" ? "timed out" :
            knownCodes.includes(code) ? code : "network or TLS failure";
        throw new MailDeliveryError(provider + " connection failed (" + reason + ").");
    }
    if (!res.ok) throw new MailDeliveryError(provider + " returned HTTP " + res.status + ".");
}

function runMailWorker(jobName, processOne) {
    let lastWarning = "";
    let lastLoggedAt = 0;
    async function tick() {
        let delay = 1000;
        try {
            if (await processOne()) delay = 0;
        } catch (error) {
            let reason = "Mail queue processing failed.";
            if (error instanceof MailDeliveryError) reason = error.message;
            else if (/^(Mongo|Mongoose)/.test(error?.name || "")) reason = "MongoDB queue operation failed. Check database connectivity and permissions.";
            const now = Date.now();
            if (reason !== lastWarning || now - lastLoggedAt >= 60000) {
                console.warn("Account mail [" + jobName + "] " + reason);
                lastWarning = reason;
                lastLoggedAt = now;
            }
        } finally { setTimeout(tick, delay).unref(); }
    }
    tick();
}
module.exports = { sendMail, runMailWorker };
