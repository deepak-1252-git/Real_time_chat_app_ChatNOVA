// Preloaded by the integration harness only. Verify real RS256 signatures without contacting Google.
if (process.env.NODE_ENV !== "test" || !process.env.CHATNOVA_TEST_GOOGLE_PEM) {
    throw new Error("This certificate fixture requires the isolated test harness.");
}
const { OAuth2Client } = require("google-auth-library");
OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => ({
    certs: { qa: process.env.CHATNOVA_TEST_GOOGLE_PEM }
});
