const mongoose = require("mongoose");
const MessageReport = require("../models/MessageReport");
const User = require("../models/userModel");

const dayMs = 86400000;

async function submitMessageReport(req, res, readEvidence, kind = "message") {
    const comment = kind === "comment";
    const unavailable = res => res.status(404).json({ message: comment ? "This comment is unavailable." : "This message is unavailable." });
    const reporter = req.user.userId;
    const { reason, details = "" } = req.body || {};
    if (!["spam", "harassment", "impersonation", "other"].includes(reason) ||
        typeof details !== "string" || details.length > 500) {
        return res.status(400).json({ message: "Select a reason and use up to 500 characters." });
    }
    if (!/^[a-f\d]{24}$/i.test(req.params.messageId)) return unavailable(res);
    const source = await readEvidence();
    const now = new Date();
    if (!source || (!comment && +source.createdAt <= +now - dayMs) || String(source.sender) === String(reporter)) return unavailable(res);

    // Multiple readers can report one group message or comment independently.
    let identity = { reporter, _id: source._id };
    if (comment) identity = { reporter, comment: source._id };
    else if (source.group) identity = { reporter, groupMessage: source._id };
    const evidence = {
        ...identity, _id: identity._id || new mongoose.Types.ObjectId(),
        ...(comment && { post: source.post }),
        ...(source.group && { group: source.group }), target: source.sender,
        day: now.toISOString().slice(0, 10), createdAt: now, expiresAt: new Date(+now + 7 * dayMs),
        sentAt: source.createdAt, excerpt: Array.from(source.text).slice(0, 280).join(""), reason, details: details.trim()
    };
    const previous = () => MessageReport.findOne(identity).select("_id").lean();
    const existing = await previous();
    if (existing) return res.json({ receipt: String(existing._id) });
    for (let slot = 0; slot < 5; slot++) {
        try {
            await MessageReport.create({ ...evidence, slot });
        } catch (err) {
            if (err.code !== 11000) throw err;
            const raced = await previous();
            if (raced) return res.json({ receipt: String(raced._id) });
            if (!err.keyPattern?.slot) throw err;
            continue;
        }
        // Deletion can overlap the initial visibility check and the evidence write.
        if (await User.countDocuments({ _id: { $in: [reporter, source.sender] } }) !== 2) {
            await MessageReport.deleteOne({ _id: evidence._id });
            return unavailable(res);
        }
        return res.status(201).json({ receipt: String(evidence._id) });
    }
    return res.status(429).json({ message: comment ? "Daily report limit reached. Try again tomorrow (UTC)." : "Daily message report limit reached. Try again tomorrow (UTC)." });
}
module.exports = { submitMessageReport };
