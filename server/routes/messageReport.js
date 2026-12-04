const Message = require("../models/Message");
const MessageReport = require("../models/MessageReport");
const Connection = require("../models/Connection");
const User = require("../models/userModel");
const ONE_DAY = 86400000;

module.exports = async function reportMessage(req, res) {
    const reporter = req.user.userId;
    const { messageId } = req.params;
    const { reason, details = "" } = req.body || {};
    if (!["spam", "harassment", "impersonation", "other"].includes(reason) ||
        typeof details !== "string" || details.length > 500) {
        return res.status(400).json({ message: "Select a reason and use up to 500 characters." });
    }
    const unavailable = () => res.status(404).json({ message: "This message is unavailable." });
    if (!/^[a-f\d]{24}$/i.test(messageId)) return unavailable();
    const now = new Date();
    const message = await Message.findOne({
        _id: messageId, receiver: reporter, sender: { $ne: reporter },
        createdAt: { $gt: new Date(now.getTime() - ONE_DAY) }
    }).select("sender message createdAt").lean();
    if (!message) return unavailable();
    const pairKey = Connection.makePairKey(reporter, message.sender);
    if (!await Connection.exists({ pairKey, status: "accepted" })) return unavailable();

    const day = now.toISOString().slice(0, 10);
    const evidence = {
        _id: message._id, reporter, target: message.sender, day, createdAt: now,
        expiresAt: new Date(now.getTime() + 7 * ONE_DAY), sentAt: message.createdAt,
        excerpt: Array.from(message.message).slice(0, 280).join(""), reason, details: details.trim()
    };
    for (let slot = 0; slot < 5; slot++) {
        try {
            await MessageReport.create({ ...evidence, slot });
        } catch (err) {
            if (err.code !== 11000) throw err;
            if (await MessageReport.exists({ _id: message._id, reporter })) {
                return res.json({ receipt: String(message._id) });
            }
            continue;
        }
        // An account deletion can overlap the authorization check and evidence write.
        if (await User.countDocuments({ _id: { $in: [reporter, message.sender] } }) !== 2) {
            await MessageReport.deleteOne({ _id: message._id });
            return unavailable();
        }
        return res.status(201).json({ receipt: String(message._id) });
    }
    res.status(429).json({ message: "Daily message report limit reached. Try again tomorrow (UTC)." });
};
