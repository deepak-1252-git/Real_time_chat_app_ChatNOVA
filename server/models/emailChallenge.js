// The high-entropy proof digest is set only after the emailed code is consumed.
// Old link tickets already have a digest and remain valid until their own expiry.
module.exports = {
    generation: String,
    codeDigest: String,
    attempts: Number,
    digest: String,
    expiresAt: Date,
    lastQueuedAt: Date,
    deliverAt: Date
};
