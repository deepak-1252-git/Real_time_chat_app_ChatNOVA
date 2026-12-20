const express = require("express");

const router = express.Router();

const { loginUser, loginWebUser } = require("../controllers/authController");

router.use("/recovery", require("./recoveryRoutes"));
router.use("/sessions", require("./sessionRoutes"));
router.use("/signup", require("./signupRoutes"));
router.post("/register", (_req, res) => res.status(410).json({ message: "Update ChatNOVA to register with email verification." }));
router.post("/login", loginUser);

const { webOrigin, refresh, logout } = require("../controllers/webAuthController");
router.use("/mobile", require("./mobileAuth"));
router.use("/web", webOrigin);
router.post("/web/login", loginWebUser);
const google = require("../controllers/googleWebLogin");
router.post("/web/google/begin", google.begin);
router.post("/web/google", google.finish);
router.post("/web/refresh", refresh);
router.post("/web/logout", logout);

module.exports = router;