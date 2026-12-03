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
        timestamps: true
    }
);

messageSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: 86400 }
);

messageSchema.index({ sender: 1, receiver: 1, createdAt: -1, _id: -1 });

const sendIndex = { sender: 1, clientMessageId: 1 };
const sendIndexOptions = { name: "unique_sender_send", unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } };
messageSchema.index(sendIndex, sendIndexOptions);
messageSchema.statics.ensureSendIndex = async function () {
    let indexes;
    try { indexes = await this.collection.indexes(); }
    catch (error) {
        if (error.code !== 26) throw error; // Fresh database with collection auto-creation disabled.
        indexes = [];
    }
    const index = indexes.find(entry => entry.name === sendIndexOptions.name);
    if (index?.unique && JSON.stringify(index.key) === JSON.stringify(sendIndex) &&
        JSON.stringify(index.partialFilterExpression) === JSON.stringify(sendIndexOptions.partialFilterExpression)) return;
    await this.collection.createIndex(sendIndex, sendIndexOptions);
};

module.exports = mongoose.model("Message", messageSchema);