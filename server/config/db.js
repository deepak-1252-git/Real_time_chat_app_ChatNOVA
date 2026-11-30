const mongoose = require("mongoose");

async function connectDB(uri) {
    await mongoose.connect(uri);
    console.log("MongoDB connected");
}

function isDatabaseReady() {
    return mongoose.connection.readyState === 1;
}

module.exports = { connectDB, isDatabaseReady };
