
// Messages on this error type are built exclusively from local labels and safe transport metadata.
class MailDeliveryError extends Error { }

async function sendMail(config, email, subject, text, html) {
    const mailProvider = process.env.MAIL_PROVIDER?.trim() ||
        (config.mail.production ? "brevo" : "mailpit");

    const headers = { "Content-Type": "application/json" };
    let url, body, provider;

    if (mailProvider === "brevo") {
        provider = "Brevo";
        const apiKey = process.env.RESEND_API_KEY?.trim();
        const senderEmail = process.env.MAIL_FROM?.trim();

        if (!apiKey || !senderEmail) {
            throw new MailDeliveryError("Brevo requires RESEND_API_KEY and MAIL_FROM.");
        }

        url = "https://api.brevo.com/v3/smtp/email";
        headers["api-key"] = apiKey;
        body = {
            sender: { name: "ChatNOVA", email: senderEmail },
            to: [{ email }],
            subject,
            textContent: text,
            ...(html && { htmlContent: html })
        };
    } else if (mailProvider === "mailpit") {
        const host = process.env.MAILPIT_HOST?.trim() || "127.0.0.1";
        provider = `Mailpit (${host}:${config.mail.port})`;
        url = `http://${host}:${config.mail.port}/api/v1/send`;
        body = {
            From: { Email: "chatnova@localhost.test" },
            To: [{ Email: email }],
            Subject: subject,
            Text: text,
            ...(html && { HTML: html })
        };
    } else {
        throw new MailDeliveryError("MAIL_PROVIDER must be brevo or mailpit.");
    }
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
            // else if (/^(Mongo|Mongoose)/.test(error?.name || "")) reason = "MongoDB queue operation failed. Check database connectivity and permissions.";
            else if (/^(Mongo|Mongoose)/.test(error?.name || "")) {
                reason = `MongoDB Error: ${error.name} | Code: ${error.code ?? "N/A"} | Type: ${error.codeName ?? "N/A"}`;
            }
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
