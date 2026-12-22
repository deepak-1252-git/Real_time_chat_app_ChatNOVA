const express = require("express");
const router = express.Router();
const {
    getUser,
    getMe,
    updateMe,
    uploadProfilePicture,
    updateMySettings,
    changeMyPassword,
    beginGoogleDeletion,
    deleteMyAccount,
    searchUsers
} = require("../controllers/userController");
const { discoverUsers } = require("../controllers/connectionController");
const { peopleProfile, myProfile } = require("../controllers/peopleProfile");

const protect = require("../middleware/authMiddleware");
const uploadProfileImage = require("../middleware/profileUpload");

router.get("/me/profile", protect, myProfile);
router.get("/:id/profile", protect, peopleProfile);
router.get("/discover", protect, discoverUsers);
router.get("/", protect, getUser);
router.get("/me", protect, getMe);
function profileImage(req, res, next) {
    uploadProfileImage.single("avatar")(req, res, (error) => {
        if (error) {
            const message = error.code === "LIMIT_FILE_SIZE"
            ? "Image must be 2 MB or smaller"
            : error.message || "Invalid image upload";
            return res.status(400).json({ success: false, message });
        }
        next();
    });
}
router.put("/me", protect, profileImage, updateMe);
router.post("/me/avatar", protect, profileImage, uploadProfilePicture);
router.get("/search", protect, searchUsers);
router.put("/me/settings", protect, updateMySettings);
const { queuePasswordCode, verifyCode, sendProof } = require("../services/emailCodes");
const { allowed } = require("../middleware/signupQuota");
router.use("/me/password", protect, async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!await allowed("change-password/" + req.user.userId, 60)) {
        return res.status(429).json({ message: "Too many requests. Please try again later." });
    }
    next();
});
router.post("/me/password/start", async (req, res) => {
    if (await allowed("change-mail/" + req.user.userId, 5)) {
        await queuePasswordCode("passwordChange", { _id: req.user.userId, password: { $type: "string" } });
    }
    res.status(202).json({ message: "Check the email address on your account for a six-digit code." });
});
router.post("/me/password/verify", async (req, res) => {
    const proof = await verifyCode("passwordChange", { _id: req.user.userId }, req.body?.code);
    return sendProof(res, proof);
});
router.put("/me/password", changeMyPassword);
router.post("/me/google-delete", protect, beginGoogleDeletion);
router.delete("/me", protect, deleteMyAccount);
router.get("/profile", protect, async (req, res) => {
    res.json({
        success: true,
        message: "Protected profile route",
        userId: req.user.userId
    });
});

module.exports = router;