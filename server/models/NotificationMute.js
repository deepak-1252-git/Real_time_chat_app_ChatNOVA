const mongoose = require("mongoose");

const id = { type: mongoose.Schema.Types.ObjectId, required: true };
const schema = new mongoose.Schema({ recipient: id, actor: id }, { versionKey: false });
schema.index({ recipient: 1, actor: 1 }, { unique: true });
schema.index({ actor: 1 });
module.exports = mongoose.model("NotificationMute", schema);
