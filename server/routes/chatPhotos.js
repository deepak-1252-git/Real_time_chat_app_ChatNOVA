const privateMedia = require("./privateMedia");
const preparePhoto = require("../services/preparePhoto");

module.exports = privateMedia({
    kind: "photo", label: "Photo", limit: 10_000_000, types: ["image/jpeg", "image/png"],
    outputType: "image/jpeg", prepare: async (bytes, type, sticker) => ({ photoData: await preparePhoto(bytes, type, { sticker }) }),
    typeError: "Choose a JPEG or PNG.", readError: "Could not read photo. Maximum size is 10 MB.",
    invalid: "Choose a valid still JPEG or PNG up to 25 megapixels."
});
