/**
 * @file messageController.js
 * @description In-app messages to staff or to whoever reported an item.
 * The sender never learns the reporter's address: the server looks it up.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const crypto = require('crypto');
const Message = require('../models/Message');
const Item = require('../models/Item');
const mailer = require('../utils/mailer');
const { logAudit } = require('../utils/auditLogger');
const { cleanText, cleanEmail, isId } = require('../utils/validate');
const { messageView, hasTrustedEmail, isPublicItem } = require('../utils/serialize');

const STAFF_INBOX = 'admin@reunite.com'; // a label for the shared inbox, never emailed

/** Returns the caller's own messages, or the shared staff inbox for staff who ask for it. */
exports.getMyMessages = async (req, res) => {
    const { user } = req;
    const wantsStaffInbox = req.query.email === STAFF_INBOX;
    if (wantsStaffInbox && user.role !== 'admin') return res.status(403).json({ error: 'Staff only.' });

    const mine = [{ recipient_id: user._id }];
    if (hasTrustedEmail(user)) mine.push({ recipient_email: user.email, recipient_id: null });

    const messages = await Message.find(wantsStaffInbox ? { recipient_email: STAFF_INBOX } : { $or: mine })
        .collation({ locale: 'en', strength: 2 })
        .sort({ created_at: -1 })
        .lean();
    res.json(messages.map(messageView));
};

exports.createMessage = async (req, res) => {
    const { body, user } = req;
    const item = isId(body.item_id) ? await Item.findById(body.item_id).lean() : null;
    const reporterEmail = item && isPublicItem(item) ? cleanEmail(item.contact_email || item.finder_email) : '';
    const toReporter = body.recipient === 'reporter' && Boolean(reporterEmail);

    const message = {
        _id: `msg_${crypto.randomUUID()}`,
        item_id: item?._id || null,
        item_title: item ? cleanText(item.title, 120) : 'General Inquiry',
        sender_name: cleanText(body.sender_name, 80),
        sender_email: cleanEmail(user?.email || body.sender_email),
        recipient_id: toReporter ? item.owner_id || null : null,
        recipient_email: toReporter ? reporterEmail : STAFF_INBOX,
        message: cleanText(body.message, 2000),
        created_at: new Date().toISOString()
    };
    if (!message.sender_name || !message.sender_email || !message.message) {
        return res.status(400).json({ error: 'Your name, a valid email and a message are required.' });
    }

    await Message.create(message);
    await logAudit({
        userId: user?._id || 'guest',
        userEmail: message.sender_email,
        action: 'MESSAGE_SEND',
        resourceType: 'Message',
        resourceId: message._id,
        details: { title: message.item_title }
    });
    if (toReporter) {
        await mailer.send({
            to: reporterEmail,
            subject: `New message about "${message.item_title}"`,
            text: `${message.sender_name} sent you a message on REUNITE about "${message.item_title}":\n\n` +
                  `${message.message}\n\nSign in to your dashboard to read it.`
        });
    }
    return res.status(201).json({ ok: true, id: message._id });
};
