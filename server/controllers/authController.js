const { issueDeviceSession } = require("../services/deviceSessions");
const { completeWebLogin } = require("./webAuthController");
const bcrypt = require("bcryptjs");
const User = require("../models/userModel");

const login = async (req, res, web) => {
    if (!web && !req.app.locals.runtime.legacyLoginEnabled) {
        return res.status(410).json({ success: false, message: "Update ChatNOVA to sign in." });
    }
    try {
        const { email, password } = req.body;

        // Check required fields
        if (typeof email !== "string" || !email || typeof password !== "string" || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        // Find user
        const exact = email.trim();
        const user = await User.findOne({ email: exact }) || (exact !== exact.toLowerCase() &&
            await User.findOne({ email: exact.toLowerCase(), emailVerifiedAt: { $type: "date" } }));

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Compare password
        const isPasswordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordCorrect) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const profile = { id: user._id, username: user.username, email: user.email, status: user.status,
            profilePicture: user.profilePicture };
        if (web) return await completeWebLogin(req, res, profile, user.authVersion);
        const token = await issueDeviceSession(user._id, req.get("user-agent"), user.authVersion);
        res.set("Cache-Control", "no-store").json({ success: true, message: "Login successful", user: profile, token });

    } catch (error) {
        console.error("Login Error:", error);

        res.status(500).json({
            success: false,
            message: "Login failed"
        });
    }
};

module.exports = {
    loginUser: (req, res) => login(req, res, false),
    loginWebUser: (req, res) => login(req, res, true)
};