/**
 * @file authCodes.js
 * @description Issues and checks six-digit email codes on the server.
 *
 * The code used to be generated and compared inside the visitor's own browser,
 * so anyone could skip it. Now the browser only ever sees what the user types.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const crypto = require('crypto');
const AuthCode = require('../models/AuthCode');
const mailer = require('./mailer');
const { keyedHash, safeEqual } = require('./session');

const LIFETIME_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const keyFor = (purpose, email) => `${purpose}:${email.toLowerCase()}`;

/** Replaces any earlier code for this email and sends a new one. */
async function issueCode(purpose, email) {
    const code = crypto.randomInt(100000, 1000000).toString();
    const _id = keyFor(purpose, email);

    await AuthCode.findOneAndUpdate(
        { _id },
        { hash: keyedHash(_id, code), attempts: 0, expires_at: new Date(Date.now() + LIFETIME_MS) },
        { upsert: true }
    );
    return mailer.send({
        to: email,
        subject: `${code} is your REUNITE code`,
        text: `Your REUNITE verification code is ${code}.\n\nIt works once and expires in 10 minutes. ` +
              'If you did not ask for it, you can ignore this email.'
    });
}

/** Checks a code. Each one works once and allows a handful of tries. */
async function consumeCode(purpose, email, code) {
    if (!/^\d{6}$/.test(String(code || ''))) return false;
    const _id = keyFor(purpose, email);

    // Counting the attempt and reading the hash in one step stops parallel guessing.
    const entry = await AuthCode.findOneAndUpdate(
        { _id, expires_at: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
        { lean: true }
    );
    if (!entry || !safeEqual(entry.hash, keyedHash(_id, code))) return false;

    const { deletedCount } = await AuthCode.deleteOne({ _id, hash: entry.hash });
    return deletedCount === 1;
}

module.exports = { issueCode, consumeCode };
