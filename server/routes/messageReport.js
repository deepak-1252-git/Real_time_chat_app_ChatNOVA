const { chatLifetime } = require("../config/chatRetention");
const Message = require("../models/Message");
const Connection = require("../models/Connection");
const { submitMessageReport } = require("../services/messageReport");

module.exports = (req, res) => submitMessageReport(req, res, async () => {
    const reporter = req.user.userId;
    const message = await Message.findOne({
        _id: req.params.messageId, deleted: { $ne: true }, receiver: reporter, sender: { $ne: reporter },
        createdAt: { $gt: new Date(Date.now() - chatLifetime) }
    }).select("sender message createdAt voice photo").lean();
    if (!message) return null;
    const pairKey = Connection.makePairKey(reporter, message.sender);
    if (!await Connection.exists({ pairKey, status: "accepted" })) return null;
    const source = { ...message, text: message.message };
    if (message.photo || message.voice) {
        const kind = message.voice ? "voice" : "photo";
        const row = await Message.findById(message._id).select("+mediaAsset +" + kind + "Data");
        const bytes = await require("../services/mediaAssets").read(row, kind);
        if (!bytes || !await Connection.exists({ pairKey, status: "accepted" })) return null;
        source.attachment = { kind, bytes };
    }
    return source;
});
