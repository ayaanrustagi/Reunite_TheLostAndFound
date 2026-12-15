/**
 * @file validate.js
 * @description Cleans text going into and coming out of the database.
 *
 * Several dashboard views build HTML from strings, so a report titled with a
 * script tag would run in a staff member's browser. Characters that can open a
 * tag or close an attribute are swapped for look-alikes, on the way in and again
 * on the way out so records saved before this check are covered too.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const IMAGE_PATTERN = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_IMAGE_LENGTH = 4_000_000;

const LOOKALIKES = { '<': '‹', '>': '›', '"': '”', "'": '’', '`': '’', '\\': '/' };

/** Trims, caps and neutralises a text value. Anything that is not text becomes ''. */
function cleanText(value, maxLength = 200) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value)
        .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
        .replace(/[<>"'`\\]/g, char => LOOKALIKES[char])
        .trim()
        .slice(0, maxLength);
}

const isId = value => typeof value === 'string' && ID_PATTERN.test(value);

/** Returns a valid email address, or ''. */
function cleanEmail(value) {
    const email = typeof value === 'string' ? value.trim() : '';
    return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : '';
}

/** Returns an inline image, or null. Links are refused so a report cannot track viewers. */
function cleanImage(value) {
    return typeof value === 'string' && value.length <= MAX_IMAGE_LENGTH && IMAGE_PATTERN.test(value) ? value : null;
}

/** Returns a finite number inside the range, or null. */
function cleanNumber(value, min, max) {
    const number = typeof value === 'number' ? value : parseFloat(value);
    return Number.isFinite(number) && number >= min && number <= max ? number : null;
}

const sameEmail = (a, b) => Boolean(a) && Boolean(b) && String(a).toLowerCase() === String(b).toLowerCase();

module.exports = { cleanText, cleanEmail, cleanImage, cleanNumber, isId, sameEmail };
