const express = require("express");
const mongoose = require("mongoose");
const protect = require("../middleware/authMiddleware");
const Report = require("../models/MessageReport");
const { unlock, lock, verified } = require("../services/reviewAccess");
const { recordNotification } = require("../services/notifications");

const router = express.Router();
const leaseMs = 5 * 60000;
const oneDayMs = 24 * 60 * 60000;
const summaryFields = "_id group comment reportedPost reportedStory reason createdAt expiresAt leaseUntil leaseId appeal.submittedAt";
const decisionReasons = new Map([
    ["violation", ["spam", "harassment", "threat", "impersonation", "other_policy_violation"]],
    ["no_violation", ["within_policy"]],
    ["insufficient_context", ["excerpt_inconclusive"]]
]);
const validId = value => typeof value === "string" && /^[a-f0-9]{24}$/.test(value);
const unavailable = res => res.status(404).json({ message: "Case unavailable. Return to the queue." });
const active = (actor, now) => ({ reviewer: actor, reviewState: "assigned",
    expiresAt: { $gt: now }, leaseUntil: { $gt: now }, reporter: { $ne: actor }, target: { $ne: actor }, "appeal.reviewer": { $ne: actor } });

function summary(row) {
    if (!row) return null;
    return { id: row._id, source: Report.sourceType(row), reason: row.reason,
        ...(row.appeal?.submittedAt && { appeal: true }), receivedAt: row.createdAt, lease: row.leaseId, until: new Date(Math.min(+row.leaseUntil, +row.expiresAt)) };
}

router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); }, protect, (req, res, next) => {
    const reviewer = req.app.locals.runtime.reviewers.get(String(req.user.userId));
    if (!reviewer || !req.user.web || !req.user.sessionId) return res.status(403).json({ message: "Staff access required." });
    req.reviewer = reviewer;
    next();
});
router.get("/access", (_req, res) => res.sendStatus(204));
router.post("/unlock", unlock);
router.post("/lock", lock);
router.use(verified);

router.post("/next", async (req, res) => {
    const actor = req.user.userId, now = new Date();
    const current = () => Report.findOne(active(actor, new Date())).select(summaryFields).lean();
    const existing = await current();
    if (existing) return res.json({ item: summary(existing), serverTime: Date.now() });
    // An expired assignment still occupies this account's unique slot until reclaimed.
    await Report.updateMany({ reviewer: actor, reviewState: "assigned",
        $or: [{ leaseUntil: { $lte: now } }, { expiresAt: { $lte: now } }] },
        { $set: { reviewState: "queued" }, $unset: { reviewer: 1, leaseUntil: 1, leaseId: 1 } });

    const lease = new mongoose.Types.ObjectId(), until = new Date(+now + leaseMs);
    // Both passes claim atomically and share the same assignment and privacy checks.
    const eligible = { expiresAt: { $gt: now }, reporter: { $ne: actor }, target: { $ne: actor }, "appeal.reviewer": { $ne: actor },
        $or: [{ reviewState: null }, { reviewState: "queued" }, { reviewState: "assigned", leaseUntil: { $lte: now } }] };
    const priority = { $or: [{ reason: "threat" }, { createdAt: { $lte: new Date(+now - oneDayMs) } }] };
    function claim(filter) {
        return Report.findOneAndUpdate(filter, {
            $set: { reviewState: "assigned", reviewer: actor, leaseId: lease, leaseUntil: until },
            $push: { reviewLog: { _id: lease, reviewer: actor, assignedAt: now, until, opens: 0 } }
        }, { sort: { createdAt: 1, _id: 1 }, returnDocument: "after" }).select(summaryFields).lean();
    }
    let row;
    try {
        row = await claim({ $and: [eligible, priority] }) || await claim(eligible);
    } catch (err) {
        if (err.code !== 11000 || !err.keyPattern?.reviewer) throw err;
    }
    // Parallel requests by this reviewer converge even when only one case was available.
    res.json({ item: summary(row || await current()), serverTime: Date.now() });
});

router.post("/:id/open", async (req, res) => {
    const id = req.params.id, lease = req.body?.lease, now = new Date();
    if (!validId(id) || !validId(lease)) return unavailable(res);
    const row = await Report.findOneAndUpdate({ _id: id, ...active(req.user.userId, now), leaseId: lease,
        "reviewLog._id": lease }, { $inc: { "reviewLog.$.opens": 1 }, $set: { "reviewLog.$.lastOpenedAt": now } },
    { returnDocument: "after" }).select("excerpt details sentAt photoAlt +photoEvidence +voiceEvidence appeal.note appeal.outcome appeal.reasonCode");
    if (!row) return unavailable(res);
    const evidence = { excerpt: row.excerpt, details: row.details, sentAt: row.sentAt };
    if (row.voiceEvidence) evidence.voice = "data:audio/wav;base64," + row.voiceEvidence.toString("base64");
    if (row.photoEvidence) {
        evidence.photo = "data:image/jpeg;base64," + row.photoEvidence.toString("base64");
        evidence.alt = row.photoAlt;
    }
    if (row.appeal?.outcome) {
        evidence.appeal = { note: row.appeal.note, originalOutcome: row.appeal.outcome, originalReason: row.appeal.reasonCode };
    }
    res.json(evidence);
});

router.post("/:id/decision", async (req, res) => {
    const id = req.params.id, { lease, outcome, reasonCode } = req.body || {}, now = new Date();
    if (!validId(id) || !validId(lease)) return unavailable(res);
    if (!decisionReasons.get(outcome)?.includes(reasonCode)) {
        return res.status(400).json({ message: "Select a valid outcome and decision reason." });
    }
    const reviewer = req.user.userId;
    const row = await Report.findOneAndUpdate({ _id: id, ...active(reviewer, now), leaseId: lease,
        reviewLog: { $elemMatch: { _id: lease, opens: { $gt: 0 } } } },
    { $set: { reviewState: "closed", outcome, decisionReason: reasonCode, decidedAt: now } },
    { returnDocument: "after" }).select("reporter outcome decisionReason decidedAt").lean();
    if (row) {
        void recordNotification({ io: req.app.locals.io, recipient: row.reporter, actor: null, type: "report_update", target: String(id), label: row.outcome });
        return res.json({ outcome: row.outcome, reasonCode: row.decisionReason, decidedAt: row.decidedAt });
    }

    // An initial decision retry can arrive after the reporter has already appealed.
    const prior = await Report.findOne({ _id: id, expiresAt: { $gt: new Date() }, $or: [
        { reviewer, leaseId: lease, reviewState: "closed" }, { "appeal.reviewer": reviewer, "appeal.leaseId": lease }
    ] }).select("outcome decisionReason decidedAt appeal.leaseId appeal.outcome appeal.reasonCode appeal.decidedAt").lean();
    if (!prior) return unavailable(res);
    const saved = String(prior.appeal?.leaseId) === lease ? prior.appeal :
        { outcome: prior.outcome, reasonCode: prior.decisionReason, decidedAt: prior.decidedAt };
    if (saved.outcome !== outcome || saved.reasonCode !== reasonCode) return res.status(409).json({ message: "A different decision was already recorded." });
    res.json({ outcome: saved.outcome, reasonCode: saved.reasonCode, decidedAt: saved.decidedAt });
});
router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not complete the review request. Try again." });
});
module.exports = router;
