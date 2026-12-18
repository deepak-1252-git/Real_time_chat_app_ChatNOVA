const express = require("express");
const { Types } = require("mongoose");
const protect = require("../middleware/authMiddleware");
const User = require("../models/userModel");
const { visibleTo, PUBLIC } = require("../services/postAccess");

const router = express.Router();
const privateDefault = { intro: "", audience: "self", revision: 0 };
const unavailable = res => res.status(404).json({ message: "No shared intro available." });

router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
}, protect);

function ownerProfile(id) {
    return User.findById(id).select("socialProfile").lean();
}

router.get("/me", async (req, res) => {
    const user = await ownerProfile(req.user.userId);
    if (!user) return unavailable(res);
    const profile = user.socialProfile ?? privateDefault;
    res.json({ ...profile, audience: profile.audience === PUBLIC ? PUBLIC : "self" });
});

router.put("/me", async (req, res) => {
    const { intro, audience, revision } = req.body ?? {};
    if (typeof intro !== "string" || intro.length > 240 || !["self", PUBLIC].includes(audience) ||
        !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
        return res.status(400).json({ message: "Choose an audience and enter up to 240 characters." });
    }

    // Saving text and audience together prevents an older tab from republishing a private edit.
    const profile = { intro: intro.trim(), audience, revision: revision + 1 };
    const result = await User.findOneAndUpdate({
        _id: req.user.userId,
        "socialProfile.revision": revision === 0 ? { $exists: false } : revision
    }, { $set: { socialProfile: profile } }, { runValidators: true, returnDocument: "before" }).select("socialProfile").lean();
    if (result) {
        // An audience change must also revoke the old readers' cached intro.
        const shared = result.socialProfile?.audience === PUBLIC || audience === PUBLIC;
        require("../services/contentChanged").changed(req, {
            author: req.user.userId, audience: shared ? PUBLIC : "self"
        }, "intro", audience === "self");
        return res.json(profile);
    }

    const user = await ownerProfile(req.user.userId);
    if (!user) return unavailable(res);
    const current = user.socialProfile ?? privateDefault;
    if (current.intro === profile.intro && current.audience === audience) return res.json(current);
    res.status(409).json({ message: "Your intro changed in another tab. Reload the saved version before editing." });
});

router.get("/:owner", async (req, res) => {
    if (!/^[0-9a-f]{24}$/i.test(req.params.owner)) return unavailable(res);
    const target = new Types.ObjectId(req.params.owner);
    if (!await visibleTo(req.user.userId, target)) return unavailable(res);
    require("../services/contentChanged").watch(req, "intro:" + target);
    const user = await User.findOne({ _id: target, "socialProfile.audience": PUBLIC })
        .select("socialProfile").lean();
    const profile = user?.socialProfile?.intro ? { intro: user.socialProfile.intro } : null;
    if (!profile) return unavailable(res);
    res.json(profile);
});

router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: "Could not load or save the social intro. Try again." });
});
module.exports = router;
