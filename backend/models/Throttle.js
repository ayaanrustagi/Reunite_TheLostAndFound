/**
 * @file Throttle.js
 * @description Request counters. Kept in the database because serverless
 * functions do not share memory, so an in-process counter would not add up.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const mongoose = require('mongoose');

const throttleSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    count: { type: Number, default: 0 },
    expires_at: { type: Date, required: true, expires: 0 }
}, { versionKey: false });

module.exports = mongoose.models.Throttle || mongoose.model('Throttle', throttleSchema);
