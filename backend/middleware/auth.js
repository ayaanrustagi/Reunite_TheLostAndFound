/**
 * @file auth.js
 * @description Request guards: who is calling, and whether they may.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const User = require('../models/User');
const { readCookie, readToken } = require('../utils/session');

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Attaches the signed-in user to req.user, or null for a visitor. */
async function attachUser(req, res, next) {
    req.user = null;
    const uid = readToken(readCookie(req));
    if (uid) req.user = await User.findById(uid).select('-password').lean();
    next();
}

/** Rejects writes sent by a page on another site (CSRF). */
function requireSameOrigin(req, res, next) {
    const { origin } = req.headers;
    if (READ_METHODS.has(req.method) || origin === undefined) return next();

    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (URL.canParse(origin) && new URL(origin).host === host) return next();
    return res.status(403).json({ error: 'Cross-site request blocked.' });
}

function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
    return next();
}

function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Staff only.' });
    return next();
}

module.exports = { attachUser, requireSameOrigin, requireUser, requireAdmin };
