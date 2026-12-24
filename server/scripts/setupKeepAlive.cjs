// Run once on an operator's machine. No network requests without --apply.
// The app and its host never need a scheduler API key.
const job = {
    title: "ChatNOVA health",
    url: "https://real-time-chat-app-59yw.onrender.com/health/live",
    enabled: true, saveResponses: false, requestMethod: 0,
    schedule: {
        timezone: "Etc/UTC", expiresAt: 0, minutes: [0, 10, 20, 30, 40, 50],
        hours: [-1], mdays: [-1], months: [-1], wdays: [-1]
    }
};

function matches(row) {
    const s = row?.schedule;
    return row?.url === job.url && row.enabled === true && row.requestMethod === 0 &&
        row.saveResponses === false && s?.expiresAt === 0 &&
        ["minutes", "hours", "mdays", "months", "wdays"].every(k =>
            Array.isArray(s[k]) && s[k].length === job.schedule[k].length &&
            job.schedule[k].every(value => s[k].includes(value)));
}

async function setup(key, request = fetch) {
    if (!key?.trim()) throw Error("Set CRON_JOB_API_KEY locally for --apply.");
    async function api(path, method = "GET") {
        let response;
        try {
            response = await request("https://api.cron-job.org/jobs" + path, {
                method, redirect: "error", signal: AbortSignal.timeout(15000),
                headers: { Authorization: "Bearer " + key.trim(), "Content-Type": "application/json" },
                ...(method === "PUT" && { body: JSON.stringify({ job }) })
            });
            if (response.ok) return await response.json();
        } catch {
            throw Error("Scheduler unavailable. Check the dashboard before retrying.");
        }
        throw Error("Scheduler returned HTTP " + response.status + ". Check your dashboard.");
    }
    const list = await api("");
    if (!Array.isArray(list?.jobs) || list.someFailed !== false) throw Error("Incomplete job list. No job created.");
    const existing = list.jobs.filter(row => row.url === job.url);
    if (existing.length) {
        if (existing.length === 1 && matches(existing[0])) return "The 10-minute health check is already configured.";
        throw Error("Existing health check found. Review it manually. No changes made.");
    }
    const result = await api("", "PUT");
    if (!Number.isSafeInteger(result?.jobId) || result.jobId < 1) throw Error("Check the scheduler for the new job.");
    const details = await api("/" + result.jobId);
    if (!matches(details?.jobDetails)) throw Error("Job created. Verify its schedule and URL manually.");
    return "10-minute GET configured. Confirm the first successful run in the dashboard.";
}

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args.length === 0) console.log("Preview only. No changes made.", JSON.stringify(job, null, 2));
    else if (args.length === 1 && args[0] === "--apply") {
        setup(process.env.CRON_JOB_API_KEY).then(console.log).catch(err => {
            console.error(err.message);
            process.exitCode = 1;
        });
    } else {
        console.error("Use no arguments for preview or --apply to configure cron-job.org.");
        process.exitCode = 1;
    }
}
module.exports = { setup, job };
