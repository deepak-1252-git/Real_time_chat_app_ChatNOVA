const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setup, job } = require("../scripts/setupKeepAlive.cjs");
const json = data => Response.json(data);
test("scheduler creates one ten-minute GET and verifies what was saved", async () => {
    const calls = [];
    const result = await setup("fixture", async (url, options) => {
        calls.push([url, options]);
        return json([{ jobs: [], someFailed: false }, { jobId: 12 }, { jobDetails: job }][calls.length - 1]);
    });
    assert.match(result, /configured/);
    assert.deepEqual(calls.map(([, o]) => o.method), ["GET", "PUT", "GET"]);
    assert.equal(calls[2][0], "https://api.cron-job.org/jobs/12");
    assert.equal(calls[1][1].redirect, "error");
    const saved = JSON.parse(calls[1][1].body).job;
    assert.equal(saved.url, "https://real-time-chat-app-59yw.onrender.com/health/live");
    assert.equal(saved.requestMethod, 0);
    assert.deepEqual(saved.schedule.minutes, [0, 10, 20, 30, 40, 50]);
    assert.ok(!calls[1][1].body.includes("fixture"));
});
test("scheduler skips existing jobs and refuses to edit conflicts or incomplete lists", async () => {
    const get = (jobs, someFailed = false) => async (_, options) => {
        assert.equal(options.method, "GET");
        return json({ jobs, someFailed });
    };
    assert.match(await setup("fixture", get([job])), /already/);
    await assert.rejects(setup("fixture", get([{ ...job, enabled: false }])), /No changes/);
    await assert.rejects(setup("fixture", get([], true)), /Incomplete/);
    await assert.rejects(setup("", get([])), /CRON_JOB_API_KEY/);
});
