const User = require("../models/userModel");
const { sendMail, runMailWorker } = require("./accountMail");
const { startCodeMailer } = require("./emailCodes");

function startRecoveryMail(config) {
    startCodeMailer("recovery", config);
    startCodeMailer("passwordChange", config);
    runMailWorker("reset notice", async () => {
        const lease = new Date(Date.now() + 30_000);
        const job = await User.findOneAndUpdate({ resetNoticeAt: { $lte: new Date() } }, { $set: { resetNoticeAt: lease } },
            { sort: { resetNoticeAt: 1 } }).select("email").lean();
        if (!job) return false;
        await sendMail(config, job.email, "Your ChatNOVA password was reset",
            "Your password was reset and your previous sessions ended. If you did not make this change, secure your mailbox and use Forgot password again.");
        await User.updateOne({ _id: job._id, resetNoticeAt: lease }, { $unset: { resetNoticeAt: 1 } });
        return true;
    });
}
module.exports = { startRecoveryMail };
