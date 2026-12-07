const Message = require("../models/Message");
const Connection = require("../models/Connection");
const { submitMessageReport } = require("../services/messageReport");

module.exports = (req, res) => submitMessageReport(req, res, async () => {
    const reporter = req.user.userId;
    const message = await Message.findOne({
        _id: req.params.messageId, receiver: reporter, sender: { $ne: reporter },
        createdAt: { $gt: new Date(Date.now() - 86400000) }
    }).select("sender message createdAt").lean();
    if (!message) return null;
    const pairKey = Connection.makePairKey(reporter, message.sender);
    if (!await Connection.exists({ pairKey, status: "accepted" })) return null;
    return { ...message, text: message.message };
});
