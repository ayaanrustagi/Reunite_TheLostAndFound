/**
 * @file itemController.js
 * @description Found-item reports: browsing, submitting, reviewing and removing.
 * Anyone may browse approved items or submit a report. Only staff can change or
 * delete one, and every change is written to the audit log.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const Item = require('../models/Item');
const { logAudit } = require('../utils/auditLogger');
const { cleanText, cleanEmail, cleanImage, cleanNumber, isId } = require('../utils/validate');
const { itemFor, ownsItem, isPublicItem } = require('../utils/serialize');

const STATUSES = new Set(['pending', 'approved', 'rejected', 'claimed']);

const auditItem = (req, action, item) => logAudit({
    userId: req.user?._id || 'guest',
    userEmail: req.user?.email || 'guest',
    action,
    resourceType: 'Item',
    resourceId: item._id,
    details: { title: item.title, status: item.status, category: item.category }
});

/** Staff get everything, reporters get their own, everyone gets approved items. */
exports.getAllItems = async (req, res) => {
    const items = await Item.find({}).sort({ created_at: -1 }).lean();
    const isAdmin = req.user?.role === 'admin';
    const visible = items.filter(item => isId(item._id) && (isAdmin || isPublicItem(item) || ownsItem(req.user, item)));
    res.json(visible.map(item => itemFor(req.user, item)));
};

/** Builds a new report from allowed fields only. It always starts as pending. */
function newItem(body, user) {
    const color = body.color && typeof body.color === 'object' ? body.color : null;
    return {
        _id: body.id,
        title: cleanText(body.title, 120),
        description: cleanText(body.description, 2000),
        category: cleanText(body.category, 60),
        location: cleanText(body.location, 120),
        date_found: cleanText(body.date_found, 40),
        contact_name: cleanText(body.contact_name, 80),
        contact_email: cleanEmail(body.contact_email),
        address: cleanText(body.address, 200),
        lat: cleanNumber(body.lat, -90, 90),
        lng: cleanNumber(body.lng, -180, 180),
        image: cleanImage(body.image),
        dhash: cleanText(body.dhash, 600) || null,
        color: color && {
            r: cleanNumber(color.r, 0, 255),
            g: cleanNumber(color.g, 0, 255),
            b: cleanNumber(color.b, 0, 255)
        },
        type: 'found',
        status: 'pending',
        created_at: new Date().toISOString(),
        created_by: user?._id || 'guest',
        owner_id: user?._id || null
    };
}

/** Picks the fields staff may edit, ignoring blanks so nothing is wiped by accident. */
function itemChanges(body) {
    const changes = {
        title: cleanText(body.title, 120),
        description: cleanText(body.description, 2000),
        category: cleanText(body.category, 60),
        location: cleanText(body.location, 120),
        date_found: cleanText(body.date_found, 40),
        status: STATUSES.has(body.status) ? body.status : ''
    };
    return Object.fromEntries(Object.entries(changes).filter(([, value]) => value));
}

exports.upsertItem = async (req, res) => {
    const id = req.body.id || req.body._id;
    if (!isId(id)) return res.status(400).json({ error: 'A valid ID is required.' });

    if (await Item.exists({ _id: id })) {
        if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only staff can change a report.' });
        const updated = await Item.findOneAndUpdate(
            { _id: id }, { $set: itemChanges(req.body) }, { returnDocument: 'after', lean: true }
        );
        await auditItem(req, 'ITEM_UPDATE', updated);
        return res.json(itemFor(req.user, updated));
    }

    const item = newItem(req.body, req.user);
    if (!item.title || !item.location || !item.contact_email) {
        return res.status(400).json({ error: 'Item name, location and a valid contact email are required.' });
    }
    const created = (await Item.create(item)).toObject();
    await auditItem(req, 'ITEM_CREATE', created);
    return res.status(201).json(itemFor(req.user, created));
};

exports.deleteItem = async (req, res) => {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'A valid ID is required.' });
    const item = await Item.findOneAndDelete({ _id: req.params.id }).lean();
    if (!item) return res.status(404).json({ error: 'Item not found.' });

    await auditItem(req, 'ITEM_DELETE', item);
    return res.json({ message: 'Item deleted successfully.' });
};
