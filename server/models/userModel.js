const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        username: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },

        emailVerifiedAt: Date,
        googleSubject: { type: String, select: false },
        socialProfile: {
            type: new mongoose.Schema({
                intro: { type: String, maxlength: 240 },
                audience: { type: String, enum: ["self", "followers", "everyone"], required: true },
                revision: { type: Number, required: true }
            }, { _id: false }),
            select: false
        },
        followBudget: { type: new mongoose.Schema({ bucket: Number, count: Number }, { _id: false }), select: false },
        authVersion: { type: Number, default: 0 },
        recovery: { type: new mongoose.Schema(require("./emailChallenge"), { _id: false }), select: false },
        passwordChange: { type: new mongoose.Schema(require("./emailChallenge"), { _id: false }), select: false },
        resetNoticeAt: { type: Date, select: false },

        password: {
            type: String,
            required() { return !this.googleSubject; }
        },

        profilePicture: {
            type: String,
            default: ""
        },

        bio: {
            type: String,
            trim: true,
            maxlength: 240,
            default: ""
        },

        lastSeen: {
            type: Date,
            default: null
        },
        
        status: {
            type: String,
            default: "offline"
        },

        preferences: {
            theme: { type: String, enum: ["light", "dark", "system"], default: "system" },
            notificationSound: { type: Boolean, default: true },
            messageSounds: { type: Boolean, default: true },
            requestSounds: { type: Boolean, default: true },
            quietHours: {
                type: new mongoose.Schema({ enabled: Boolean, start: String, end: String, timeZone: String }, { _id: false })
            },
            notificationVolume: { type: String, enum: ["low", "medium", "high"], default: "medium" },
            notificationSoundType: { type: String, enum: ["default", "softPop", "classic", "minimal", "digital"], default: "default" },
            showOnlineStatus: { type: Boolean, default: true },
            showLastSeen: { type: Boolean, default: true }
        }
    },
    {
        timestamps: true
    }
);

userSchema.index({ googleSubject: 1 }, {
    unique: true, partialFilterExpression: { googleSubject: { $type: "string" } }
});
userSchema.index({ email: 1 }, { name: "email_signup_lookup", collation: { locale: "en", strength: 2 } });

userSchema.index({ "passwordChange.deliverAt": 1 }, { sparse: true });
userSchema.index({ "recovery.deliverAt": 1 }, { sparse: true });
userSchema.index({ resetNoticeAt: 1 }, { sparse: true });

const User = mongoose.model("User", userSchema);

module.exports = User;