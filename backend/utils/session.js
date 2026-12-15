/**
 * @file session.js
 * @description Signed session cookies.
 *
 * The browser used to keep its own copy of the user in localStorage and the API
 * believed whatever id it was sent. Now the server issues an httpOnly cookie
 * holding a user id and an expiry, signed with JWT_SECRET, and every request is
 * checked against it. The role is never stored in the cookie: it is read from
 * the database each time, so demoting an admin takes effect immediately.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const crypto = require('crypto');

const COOKIE_NAME = 'reunite_sid';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const IS_HOSTED = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

// Local runs without a secret get a random one, so sessions end on restart.
const devSecret = crypto.randomBytes(32).toString('hex');

/** Returns the signing key, refusing to run hosted without a real secret. */
function signingKey() {
    const secret = process.env.JWT_SECRET;
    if (secret) return secret;
    if (IS_HOSTED) throw new Error('JWT_SECRET is not set');
    return devSecret;
}

/** Keyed hash, labelled so a session signature can never double as a login code hash. */
function keyedHash(label, value) {
    return crypto.createHmac('sha256', signingKey()).update(`${label}:${value}`).digest('base64url');
}

/** Constant-time string comparison that tolerates different lengths. */
function safeEqual(a, b) {
    const left = crypto.createHash('sha256').update(String(a)).digest();
    const right = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(left, right);
}

function createToken(userId) {
    const body = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + MAX_AGE_MS })).toString('base64url');
    return `${body}.${keyedHash('session', body)}`;
}

/** Returns the user id in a valid, unexpired token, or null. */
function readToken(token) {
    const [body, signature, extra] = String(token || '').split('.');
    if (!body || !signature || extra !== undefined) return null;
    if (!safeEqual(signature, keyedHash('session', body))) return null;

    try {
        const { uid, exp } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        return typeof uid === 'string' && Number(exp) > Date.now() ? uid : null;
    } catch {
        return null;
    }
}

function readCookie(req) {
    const match = String(req.headers.cookie || '')
        .split(';')
        .map(part => part.trim())
        .find(part => part.startsWith(`${COOKIE_NAME}=`));
    return match ? match.slice(COOKIE_NAME.length + 1) : null;
}

/**
 * Hosted cookies are SameSite=None so signing in still works when the app is
 * framed by Google Sites. Partitioned ties the cookie to the site it was set
 * under, and the Origin check in middleware/auth.js blocks cross-site writes.
 */
function cookieOptions() {
    return IS_HOSTED
        ? { httpOnly: true, secure: true, sameSite: 'none', partitioned: true, path: '/' }
        : { httpOnly: true, sameSite: 'lax', path: '/' };
}

function startSession(res, userId) {
    res.cookie(COOKIE_NAME, createToken(userId), { ...cookieOptions(), maxAge: MAX_AGE_MS });
}

function endSession(res) {
    res.clearCookie(COOKIE_NAME, cookieOptions());
}

module.exports = { startSession, endSession, readToken, readCookie, keyedHash, safeEqual };
