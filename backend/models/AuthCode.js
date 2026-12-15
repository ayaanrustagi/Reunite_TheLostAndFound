/**
 * @file AuthCode.js
 * @description One-time email codes. Only a keyed hash of the code is stored.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const mongoose = require('mongoose');

const authCodeSchema = new mongoose.Schema({
    _id: { type: String, required: true }, // "<purpose>:<lowercase email>"
    hash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expires_at: { type: Date, required: true, expires: 0 } // Mongo deletes it once passed
}, { versionKey: false });

module.exports = mongoose.models.AuthCode || mongoose.model('AuthCode', authCodeSchema);
