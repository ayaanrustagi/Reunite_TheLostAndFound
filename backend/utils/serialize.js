/**
 * @file serialize.js
 * @description Decides which fields of a record each kind of viewer may see.
 *
 * Nothing is sent to the browser unless it is named here. The API used to return
 * whole database documents, which put reporters' names and emails in public.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const { cleanText, cleanEmail, cleanImage, cleanNumber, sameEmail } = require('./validate');

/**
 * An email match only proves ownership if the address was confirmed. Accounts
 * made before server-side confirmation have no flag and are treated as confirmed.
 */
const hasTrustedEmail = user => user.email_verified !== false;

/** True when the record belongs to the signed-in user. */
function ownsRecord(user, record, emailFields) {
    if (!user) return false;
    if (record.owner_id) return record.owner_id === user._id;
    if (record.created_by === user._id) return true;
    return hasTrustedEmail(user) && emailFields.some(field => sameEmail(record[field], user.email));
}

const ITEM_EMAILS = ['contact_email', 'finder_email'];
const CLAIM_EMAILS = ['claimant_email', 'claimer_email'];

const ownsItem = (user, item) => ownsRecord(user, item, ITEM_EMAILS);
const ownsClaim = (user, claim) => ownsRecord(user, claim, CLAIM_EMAILS);

const PUBLIC_STATUSES = new Set(['approved', 'claimed']);
const statusOf = record => cleanText(record.status || 'pending', 20).toLowerCase();
const isPublicItem = item => PUBLIC_STATUSES.has(statusOf(item));

/** What any visitor may see: the object, never the person who handed it in. */
function publicItem(item) {
    const color = item.color || {};
    return {
        id: item._id,
        title: cleanText(item.title || item.item_name, 120),
        description: cleanText(item.description, 2000),
        category: cleanText(item.category, 60),
        location: cleanText(item.location, 120),
        date_found: cleanText(item.date_found, 40),
        created_at: cleanText(item.created_at, 40),
        type: cleanText(item.type || 'found', 20),
        status: statusOf(item),
        image: cleanImage(item.image),
        dhash: cleanText(item.dhash, 600) || null,
        color: item.color
            ? {
                  r: cleanNumber(color.r, 0, 255),
                  g: cleanNumber(color.g, 0, 255),
                  b: cleanNumber(color.b, 0, 255)
              }
            : null
    };
}

/** Staff and the reporter also see contact details and the map pin. */
function privateItem(item, user) {
    return {
        ...publicItem(item),
        contact_name: cleanText(item.contact_name || item.finder_name, 80),
        contact_email: cleanEmail(item.contact_email || item.finder_email),
        contact_phone: cleanText(item.contact_phone || item.finder_phone, 30),
        address: cleanText(item.address, 200),
        lat: cleanNumber(item.lat, -90, 90),
        lng: cleanNumber(item.lng, -180, 180),
        mine: ownsItem(user, item)
    };
}

function itemFor(user, item) {
    const mayViewPrivate = user && (user.role === 'admin' || ownsItem(user, item));
    return mayViewPrivate ? privateItem(item, user) : publicItem(item);
}

function claimFor(user, claim) {
    return {
        id: claim._id,
        item_id: cleanText(claim.item_id, 64),
        claimant_name: cleanText(claim.claimant_name || claim.claimer_name, 80),
        claimant_email: cleanEmail(claim.claimant_email || claim.claimer_email),
        claimant_phone: cleanText(claim.claimant_phone || claim.claimer_phone, 30),
        message: cleanText(claim.message || claim.description, 2000),
        description: cleanText(claim.description || claim.message, 2000),
        image: cleanImage(claim.image || claim.proof_image),
        status: statusOf(claim),
        created_at: cleanText(claim.created_at, 40),
        mine: ownsClaim(user, claim)
    };
}

function messageView(message) {
    return {
        id: message._id,
        item_id: cleanText(message.item_id, 64) || null,
        item_title: cleanText(message.item_title, 120),
        sender_name: cleanText(message.sender_name, 80),
        sender_email: cleanEmail(message.sender_email),
        message: cleanText(message.message, 2000),
        created_at: cleanText(message.created_at, 40)
    };
}

function auditView(log) {
    const details = log.details || {};
    return {
        userEmail: cleanText(log.userEmail, 254),
        action: cleanText(log.action, 40),
        resourceType: cleanText(log.resourceType, 40),
        resourceId: cleanText(log.resourceId, 64),
        details: { title: cleanText(details.title, 120), status: cleanText(details.status, 20) },
        timestamp: log.timestamp
    };
}

function userView(user) {
    return {
        id: user._id,
        email: cleanEmail(user.email),
        full_name: cleanText(user.full_name, 80),
        role: user.role === 'admin' ? 'admin' : 'student'
    };
}

module.exports = {
    itemFor, claimFor, messageView, auditView, userView,
    ownsItem, ownsClaim, isPublicItem, hasTrustedEmail, statusOf
};
