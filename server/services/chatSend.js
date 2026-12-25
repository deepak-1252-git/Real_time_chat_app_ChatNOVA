const Message = require("../models/Message");

const retryWindow = 15 * 60_000;
function validKey(key, now = Date.now()) {
    if (typeof key !== "string" || !/^\d{13}\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(key)) return false;
    const created = Number(key.slice(0, 13));
    return created >= now - retryWindow && created <= now + 300000;
}

async function saveChatMessage(fields) {
    try {
        return { record: await Message.create(fields), inserted: true };
    } catch (err) {
        if (!fields.clientMessageId || err.code !== 11000 || !err.keyPattern?.clientMessageId) throw err;
        const record = await Message.findOne({ sender: fields.sender, clientMessageId: fields.clientMessageId }).lean();
        if (!record) throw err;
        if (!require("./messageExtras").sameExtras(record, fields) || record.deleted || record.photo || record.voice || String(record.receiver) !== fields.receiver || record.message !== fields.message) return { conflict: true };
        return { record, inserted: false };
    }
}

function chatPayload(record) {
    return { ...(record.replyTo && { replyTo: record.replyTo }), ...(record.stickerId && { stickerId: record.stickerId }),
        ...(record.photo && { photo: true }), ...(record.voice && { voiceMs: record.voiceMs }),
        _id: record._id, senderId: record.sender, receiverId: record.receiver, message: record.message,
        clientMessageId: record.clientMessageId, createdAt: record.createdAt, isRead: record.isRead,
        isDelivered: record.isDelivered, deliveredAt: record.deliveredAt,
        reactions: (record.reactions || []).map(r => ({ userId: String(r.user), emoji: r.emoji })) };
}
module.exports = { validKey, saveChatMessage, chatPayload };
