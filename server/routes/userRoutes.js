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
router.put("/me", protect, updateMe);
router.post("/me/avatar", protect, (req, res, next) => {
    uploadProfileImage.single("avatar")(req, res, (error) => {
        if (error) {
            const message = error.code === "LIMIT_FILE_SIZE"
            ? "Image must be 2 MB or smaller"
            : error.message || "Invalid image upload";
            return res.status(400).json({ success: false, message });
        }
        next();
    });
}, uploadProfilePicture);
router.get("/search", protect, searchUsers);
router.put("/me/settings", protect, updateMySettings);
router.put("/me/password", protect, changeMyPassword);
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