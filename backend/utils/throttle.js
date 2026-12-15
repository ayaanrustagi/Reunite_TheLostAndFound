/**
 * @file throttle.js
 * @description Limits how often an action can be repeated.
 *
 * A whole school usually shares one public IP address, so per-IP limits are set
 * high and the tight limits are per account.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const Throttle = require('../models/Throttle');
const { keyedHash } = require('./session');

const MINUTE = 60 * 1000;

/** Counts one use and returns true while the caller is still within the limit. */
async function withinLimit(name, subject, limit, windowMs) {
    const window = Math.floor(Date.now() / windowMs);
    // Hashed so the collection never holds readable emails or IP addresses.
    const key = keyedHash('throttle', `${name}:${String(subject).toLowerCase()}:${window}`);
    const bump = () => Throttle.findOneAndUpdate(
        { _id: key },
        { $inc: { count: 1 }, $setOnInsert: { expires_at: new Date((window + 1) * windowMs) } },
        { upsert: true, returnDocument: 'after', lean: true }
    );
    // Two first requests can race to insert the same counter; the loser retries.
    const entry = await bump().catch(err => {
        if (err.code === 11000) return bump();
        throw err;
    });
    return entry.count <= limit;
}

/** Express guard: allows `limit` calls per IP address in each window. */
function limitByIp(name, limit, windowMs) {
    return async (req, res, next) => {
        if (await withinLimit(name, req.ip, limit, windowMs)) return next();
        return res.status(429).json({ error: 'Too many requests. Please wait a few minutes and try again.' });
    };
}

module.exports = { withinLimit, limitByIp, MINUTE };
