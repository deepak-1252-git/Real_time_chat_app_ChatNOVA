const Connection = require("../models/Connection");
const User = require("../models/userModel");
const { isId, readablePost, PUBLIC } = require("../services/postAccess");
const { validKey, saveChatMessage, chatPayload } = require("../services/chatSend");
const { emitAlertTone } = require("../services/notificationSounds");

// A share is a normal direct message with a canonical, app-relative link.
// Never copy the photo, caption, access token or a client-supplied URL into chat.
module.exports = async function sharePost(req, res) {
    const sender = String(req.user.userId);
    const { receiverId, clientMessageId } = req.body || {};
    if (!isId(receiverId) || !validKey(clientMessageId) || !isId(req.params.id) ||
        receiverId.toLowerCase() === sender) {
        return res.status(400).json({ message: "Invalid or expired share request." });
    }
    const receiver = receiverId.toLowerCase();
    const unavailable = () => res.status(404).json({ message: "This post can’t be shared with that connection." });
    const pairKey = Connection.makePairKey(sender, receiver);
    const connection = await Connection.exists({ pairKey, status: "accepted" });
    if (!connection) return unavailable();

    const [post, target, person] = await Promise.all([
        readablePost(sender, req.params.id, "audience"),
        readablePost(receiver, req.params.id, "audience"),
        User.exists({ _id: receiver })
    ]);
    if (!person || post?.audience !== PUBLIC || target?.audience !== PUBLIC ||
        !await Connection.exists({ _id: connection._id, status: "accepted" })) return unavailable();

    const io = req.app.locals.io;
    const viewers = io?.sockets.adapter.rooms.get("user:" + receiver);
    const isRead = [...(viewers || [])].some(id => io.sockets.sockets.get(id)?.activeChat === sender);
    const saved = await saveChatMessage({
        sender, receiver, clientMessageId, isRead, message: "/posts/" + post._id
    });
    if (saved.conflict) return res.status(409).json({ message: "This send ID belongs to another message." });
    const payload = chatPayload(saved.record);
    if (saved.inserted && io) {
        io.to("user:" + receiver).emit("receiveMessage", payload);
        io.to("user:" + sender).emit("messageSent", payload);
        void emitAlertTone(io, "message", sender, receiver);
    }
    res.status(saved.inserted ? 201 : 200).json({ message: payload });
};
