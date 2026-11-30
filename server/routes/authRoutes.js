const express = require("express");

const router = express.Router();

const {
    registerUser,
    loginUser, loginWebUser
} = require("../controllers/authController");

router.use("/sessions", require("./sessionRoutes"));
router.post("/register", registerUser);
router.post("/login", loginUser);

const { webOrigin, refresh, logout } = require("../controllers/webAuthController");
router.use("/web", webOrigin);
router.post("/web/login", loginWebUser);
router.post("/web/refresh", refresh);
router.post("/web/logout", logout);

module.exports = router;