const { chatLifetime } = require("../config/chatRetention");
const Message = require("../models/Message");
const Connection = require("../models/Connection");
const { erase, messageIds } = require("../services/eraseMessages");
const router = require("express").Router({ mergeParams: true });

router.use(async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const { peer } = req.params;
    if (!/^[a-f0-9]{24}$/.test(peer) || !await Connection.exists({
        pairKey: Connection.makePairKey(req.user.userId, peer), status: "accepted"
    })) return res.status(404).json({ message: "Conversation unavailable." });
    next();
});

router.get("/shared", async (req, res) => {
    const sender = req.user.userId, receiver = req.params.peer;
    const rows = await Message.find({ photo: true, deleted: { $ne: true },
        createdAt: { $gt: new Date(Date.now() - chatLifetime) },
        $or: [{ sender, receiver }, { sender: receiver, receiver: sender }]
    }).select("_id createdAt").sort({ createdAt: -1, _id: -1 }).lean();
    res.json({ photos: rows });
});

router.post("/delete", async (req, res) => {
    const sender = String(req.user.userId), receiver = req.params.peer;
    const ids = messageIds(req.body);
    if (!ids) return res.status(400).json({ message: "Choose up to 100 messages." });
    if (!await erase(Message, { sender, receiver }, ids)) {
        return res.status(404).json({ message: "Only your available messages can be deleted." });
    }
    const io = req.app.locals.io;
    io?.to("user:" + sender).emit("messagesErased", { peer: receiver, ids });
    io?.to("user:" + receiver).emit("messagesErased", { peer: sender, ids });
    res.sendStatus(204);
});

module.exports = router;
