/**
 * @file app.js
 * @description The API, shared by server.js (local) and api/index.js (Vercel).
 * Both used to list the routes themselves and had drifted apart: rate limits and
 * security headers existed only locally.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const express = require('express');
const helmet = require('helmet');
const connectDB = require('./db');
const { attachUser, requireSameOrigin } = require('./middleware/auth');

const api = express();

api.set('trust proxy', 1); // one proxy (Vercel) sits in front and sets the client IP
api.use(helmet({ contentSecurityPolicy: false, frameguard: false }));
api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store'); // replies differ per user
    next();
});
api.use(requireSameOrigin);
// Photos are compressed in the browser first, so 5 MB is plenty.
api.use(express.json({ limit: '5mb' }));
api.use((req, res, next) => {
    req.body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    next();
});

/** Which optional features this install has switched on. */
api.get('/api/config', (req, res) => {
    res.json({ aiMatch: Boolean(process.env.GROQ_API_KEY) });
});

api.use(async (req, res, next) => {
    try {
        await connectDB();
    } catch (err) {
        console.error('Database connection failed:', err.message);
        return res.status(500).json({ error: 'Database connection failed' });
    }
    return next();
});
api.use(attachUser);

api.use('/api/auth', require('./routes/auth'));
api.use('/api/items', require('./routes/items'));
api.use('/api/claims', require('./routes/claims'));
api.use('/api/messages', require('./routes/messages'));
api.use('/api/audit', require('./routes/audit'));
api.use('/api/match', require('./routes/match'));
api.use('/api/sensors', require('./routes/sensors'));
api.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Express needs all four arguments to treat this as the error handler.
// eslint-disable-next-line no-unused-vars
api.use((err, req, res, next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('API error:', err);
    const message = status === 413 ? 'That photo is too large.' : status === 500 ? 'Something went wrong.' : 'Bad request.';
    res.status(status).json({ error: message });
});

module.exports = api;
