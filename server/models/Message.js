const mongoose = require("mongoose");

const messageSchema = new mongoose.Schema(
    {
        sender: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        receiver: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        clientMessageId: String,
        replyTo: mongoose.Schema.Types.ObjectId,
        stickerId: String,
        deleted: Boolean,
        mediaAsset: { type: mongoose.Schema.Types.ObjectId, select: false },
        photo: Boolean,
        photoData: { type: Buffer, select: false },
        photoDigest: { type: String, select: false },
        photoHour: Number,
        photoSlot: Number,
        voice: Boolean,
        voiceMs: Number,
        voiceData: { type: Buffer, select: false },
        voiceDigest: { type: String, select: false },
        voiceHour: Number,
        voiceSlot: Number,
        message: {
            type: String,
            required: true,
            trim: true
        },

           isDelivered: {
            type: Boolean,
            default: false
        },

        deliveredAt: {
            type: Date,
            default: null
        },

        isRead: {
            type: Boolean,
            default: false
        },

        reactions: [{
            user: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                required: true
            },
            emoji: {
                type: String,
                required: true,
                enum: ["👍", "❤️", "😂", "😮", "😢", "🔥"]
            }
        }]
    },
    {
        timestamps: true, autoIndex: false
    }
);

messageSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: require("../config/chatRetention").seconds }
);

messageSchema.index({ sender: 1, receiver: 1, createdAt: -1, _id: -1 });

messageSchema.index({ sender: 1, receiver: 1, updatedAt: 1 });

const sendIndexes = [
    [{ sender: 1, clientMessageId: 1 }, { name: "unique_sender_send", unique: true,
        partialFilterExpression: { clientMessageId: { $type: "string" } } }],
    [{ sender: 1, photoHour: 1, photoSlot: 1 }, { name: "hourly_photo_slots", unique: true,
        partialFilterExpression: { photo: true } }],
    [{ sender: 1, voiceHour: 1, voiceSlot: 1 }, { name: "hourly_voice_slots", unique: true,
        partialFilterExpression: { voice: true } }]
];
for (const [key, options] of sendIndexes) messageSchema.index(key, options);
messageSchema.statics.ensureSendIndex = async function () {
    let indexes;
    try { indexes = await this.collection.indexes(); }
    catch (error) {
        if (error.code !== 26) throw error; // Fresh database with collection auto-creation disabled.
        indexes = [];
    }
    for (const [key, options] of sendIndexes) {
        const index = indexes.find(entry => entry.name === options.name);
        if (index?.unique && JSON.stringify(index.key) === JSON.stringify(key) &&
            JSON.stringify(index.partialFilterExpression) === JSON.stringify(options.partialFilterExpression)) continue;
        await this.collection.createIndex(key, options);
    }
};

module.exports = mongoose.model("Message", messageSchema);