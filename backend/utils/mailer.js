/**
 * @file mailer.js
 * @description Server-side email: sign-in codes, claim notices and box alerts.
 *
 * Sends through Gmail with an App Password. If email is not configured the app
 * still runs: alerts are logged and email sign-in is switched off.
 *
 * Environment variables (all optional):
 *   ALERT_EMAIL_USER      Gmail address to send from
 *   ALERT_EMAIL_APP_PASS  Gmail App Password (not the account password)
 *   ALERT_EMAIL_TO        Where "box is full" alerts go
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const nodemailer = require('nodemailer');

const READY_CACHE_MS = 10 * 60 * 1000;
const FAILED_CACHE_MS = 60 * 1000;

let transporter = null;
let readiness = { ok: false, until: 0 };

function getTransporter() {
    const { ALERT_EMAIL_USER, ALERT_EMAIL_APP_PASS } = process.env;
    if (!ALERT_EMAIL_USER || !ALERT_EMAIL_APP_PASS) return null;

    transporter ??= nodemailer.createTransport({
        service: 'gmail',
        auth: { user: ALERT_EMAIL_USER, pass: ALERT_EMAIL_APP_PASS },
        connectionTimeout: 8000
    });
    return transporter;
}

/** True when the mail account is configured and Gmail accepts the login. */
async function isReady() {
    if (Date.now() < readiness.until) return readiness.ok;

    const mail = getTransporter();
    let ok = false;
    if (mail) {
        try {
            ok = await mail.verify();
        } catch (err) {
            console.error('[MAIL] Login check failed:', err.message);
        }
    }
    readiness = { ok, until: Date.now() + (ok ? READY_CACHE_MS : FAILED_CACHE_MS) };
    return ok;
}

/** Sends one plain-text email. Returns false instead of throwing. */
async function send({ to, subject, text }) {
    const mail = getTransporter();
    if (!mail || !to) return false;
    try {
        await mail.sendMail({ from: `REUNITE <${process.env.ALERT_EMAIL_USER}>`, to, subject, text });
        return true;
    } catch (err) {
        console.error('[MAIL] Send failed:', err.message);
        return false;
    }
}

async function sendBoxFullAlert({ deviceId, fillPercent, location }) {
    const sent = await module.exports.send({
        to: process.env.ALERT_EMAIL_TO,
        subject: `REUNITE: Lost & Found box "${deviceId}" needs emptying`,
        text: `Box "${deviceId}"${location ? ` (${location})` : ''} is at ${fillPercent}% capacity.\n\n` +
              'Log in to the REUNITE admin dashboard to confirm and clear it.'
    });
    if (!sent) console.log(`[ALERT] Box "${deviceId}" is at ${fillPercent}% (no email sent)`);
    return { sent };
}

module.exports = { isReady, send, sendBoxFullAlert };
