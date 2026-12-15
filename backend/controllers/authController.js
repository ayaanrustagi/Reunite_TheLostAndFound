/**
 * @file authController.js
 * @description Sign-up, sign-in by password or email code, and sign-out.
 * Passwords are hashed with bcrypt at 12 rounds.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const mailer = require('../utils/mailer');
const { issueCode, consumeCode } = require('../utils/authCodes');
const { logAudit } = require('../utils/auditLogger');
const { startSession, endSession, safeEqual } = require('../utils/session');
const { withinLimit, MINUTE } = require('../utils/throttle');
const { cleanText, cleanEmail } = require('../utils/validate');
const { userView } = require('../utils/serialize');

const SALT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72; // bcrypt ignores anything longer

// Compared against when no account exists, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), SALT_ROUNDS);

// This code was published in src/core/config.js, so it can never be accepted again.
const REVOKED_ADMIN_CODES = new Set(['FBLA2025']);

/** Finds an account by email. Capital letters do not matter. */
async function findByEmail(email) {
    return (await User.findOne({ email }).lean())
        || User.findOne({ email }).collation({ locale: 'en', strength: 2 }).lean();
}

const auditUser = (action, user, details = {}) => logAudit({
    userId: user._id, userEmail: user.email, action, resourceType: 'User', resourceId: user._id, details
});

const tooMany = res => res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });

/** Tells the sign-in page whether email codes are available. */
exports.getOptions = async (req, res) => {
    res.json({ emailCodes: await mailer.isReady() });
};

exports.getMe = (req, res) => {
    res.json(userView(req.user));
};

exports.logout = (req, res) => {
    endSession(res);
    res.json({ ok: true });
};

exports.login = async (req, res) => {
    const email = cleanEmail(req.body.email);
    const { password } = req.body;
    if (!email || typeof password !== 'string' || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
    }
    if (!(await withinLimit('login', `${email}|${req.ip}`, 10, 15 * MINUTE))) return tooMany(res);
    if (!(await withinLimit('login-account', email, 50, 15 * MINUTE))) return tooMany(res);

    const user = await findByEmail(email);
    const stored = typeof user?.password === 'string' ? user.password : '';
    const isHashed = stored.startsWith('$2');
    const bcryptMatch = await bcrypt.compare(password, isHashed ? stored : DUMMY_HASH);
    // A few early accounts were saved before hashing. They are upgraded below.
    const matches = isHashed ? bcryptMatch : Boolean(stored) && safeEqual(stored, password);

    if (!matches) {
        await auditUser('LOGIN_FAILED', { _id: user?._id || 'unknown', email });
        return res.status(401).json({ error: 'That email and password do not match.' });
    }
    if (!isHashed) {
        await User.updateOne({ _id: user._id }, { password: await bcrypt.hash(password, SALT_ROUNDS) });
    }

    await auditUser('USER_LOGIN', user);
    startSession(res, user._id);
    return res.json(userView(user));
};

/**
 * Emails a code. The reply is the same whether or not the account exists, so
 * this cannot be used to find out who has signed up.
 */
exports.requestCode = async (req, res) => {
    const email = cleanEmail(req.body.email);
    const purpose = req.body.purpose === 'signup' ? 'signup' : 'login';
    if (!email) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!(await mailer.isReady())) return res.status(503).json({ error: 'Email codes are not available right now.' });
    if (!(await withinLimit('code', email, 5, 60 * MINUTE))) return tooMany(res);

    const user = await findByEmail(email);
    if (purpose === 'login' && user) {
        await issueCode('login', user.email);
    } else if (purpose === 'signup' && !user) {
        await issueCode('signup', email);
    } else if (purpose === 'signup') {
        await mailer.send({
            to: user.email,
            subject: 'You already have a REUNITE account',
            text: 'Someone tried to sign up with this email, but it already has an account. ' +
                  'Use the sign-in page instead. If this was not you, no action is needed.'
        });
    }
    return res.json({ ok: true });
};

exports.loginWithCode = async (req, res) => {
    const email = cleanEmail(req.body.email);
    const user = email ? await findByEmail(email) : null;
    if (!user || !(await consumeCode('login', user.email, req.body.code))) {
        return res.status(401).json({ error: 'That code is wrong or has expired.' });
    }
    if (user.email_verified === false) await User.updateOne({ _id: user._id }, { email_verified: true });

    await auditUser('USER_LOGIN', user);
    startSession(res, user._id);
    return res.json(userView(user));
};

/** Staff sign-up needs the server's admin code, and stays closed if none is set. */
function isValidAdminCode(code) {
    const secret = process.env.ADMIN_SECRET;
    if (!secret || REVOKED_ADMIN_CODES.has(secret)) {
        console.error('ADMIN_SECRET is missing or was published. Staff sign-up is closed until it is changed.');
        return false;
    }
    return typeof code === 'string' && safeEqual(code, secret);
}

exports.register = async (req, res) => {
    const email = cleanEmail(req.body.email);
    const fullName = cleanText(req.body.full_name, 80);
    const { password } = req.body;
    const role = req.body.role === 'admin' ? 'admin' : 'student';

    if (!email || !fullName) return res.status(400).json({ error: 'Name and a valid email are required.' });
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Use a password between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.` });
    }
    if (role === 'admin') {
        if (!(await withinLimit('admin-code', req.ip, 10, 60 * MINUTE))) return tooMany(res);
        if (!isValidAdminCode(req.body.admin_code)) return res.status(403).json({ error: 'Invalid admin code.' });
    }

    const codesAvailable = await mailer.isReady();
    if (codesAvailable && !(await consumeCode('signup', email, req.body.code))) {
        return res.status(400).json({ error: 'That code is wrong or has expired.' });
    }
    if (await findByEmail(email)) return res.status(409).json({ error: 'That email already has an account. Please sign in.' });

    const user = await User.create({
        _id: `user_${crypto.randomUUID()}`,
        email,
        full_name: fullName,
        password: await bcrypt.hash(password, SALT_ROUNDS),
        role,
        email_verified: codesAvailable,
        created_at: new Date().toISOString()
    });

    await auditUser('USER_REGISTER', user);
    startSession(res, user._id);
    return res.status(201).json(userView(user));
};
