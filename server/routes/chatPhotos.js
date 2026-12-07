const privateMedia = require("./privateMedia");
const preparePhoto = require("../services/preparePhoto");

module.exports = privateMedia({
    kind: "photo", label: "Photo", limit: "3mb", types: ["image/jpeg", "image/png"],
    outputType: "image/jpeg", prepare: async (bytes, type) => ({ photoData: await preparePhoto(bytes, type) }),
    typeError: "Choose a JPEG or PNG.", readError: "Could not read photo. Maximum size is 3 MiB.",
    invalid: "Choose a valid still JPEG or PNG up to 16 megapixels."
});
