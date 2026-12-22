const { startCodeMailer } = require("./emailCodes");

function startSignupMailer(config) {
    startCodeMailer("signup", config);
}
module.exports = { startSignupMailer };
