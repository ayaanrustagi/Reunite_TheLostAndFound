/**
 * @file claimController.js
 * @description Ownership claims on found items. A claim holds someone's name,
 * email and proof of ownership, so only that person and staff can read it.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const Claim = require('../models/Claim');
const Item = require('../models/Item');
const mailer = require('../utils/mailer');
const { logAudit } = require('../utils/auditLogger');
const { cleanText, cleanEmail, cleanImage, isId } = require('../utils/validate');
const { claimFor, ownsClaim, statusOf } = require('../utils/serialize');

const STATUSES = new Set(['pending', 'under_review', 'approved', 'rejected']);

const auditClaim = (req, action, claim) => logAudit({
    userId: req.user?._id || 'guest',
    userEmail: req.user?.email || 'guest',
    action,
    resourceType: 'Claim',
    resourceId: claim._id,
    details: { item_id: claim.item_id, status: claim.status }
});

/** Visitors get an empty list, users their own claims, staff all of them. */
exports.getAllClaims = async (req, res) => {
    if (!req.user) return res.json([]);
    const claims = await Claim.find({}).sort({ created_at: -1 }).lean();
    const isAdmin = req.user.role === 'admin';
    const visible = claims.filter(claim => isId(claim._id) && (isAdmin || ownsClaim(req.user, claim)));
    return res.json(visible.map(claim => claimFor(req.user, claim)));
};

/** Lets the person who reported the item know, without sharing who claimed it. */
async function notifyReporter(item) {
    await mailer.send({
        to: cleanEmail(item.contact_email || item.finder_email),
        subject: 'Someone claimed an item you reported',
        text: `A claim was submitted for "${cleanText(item.title, 120)}". Staff will check it, so there is nothing you need to do.`
    });
}

exports.upsertClaim = async (req, res) => {
    const id = req.body.id || req.body._id;
    if (!isId(id)) return res.status(400).json({ error: 'A valid ID is required.' });

    if (await Claim.exists({ _id: id })) {
        if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only staff can change a claim.' });
        if (!STATUSES.has(req.body.status)) return res.status(400).json({ error: 'Unknown claim status.' });
        const updated = await Claim.findOneAndUpdate(
            { _id: id }, { $set: { status: req.body.status } }, { returnDocument: 'after', lean: true }
        );
        await auditClaim(req, 'CLAIM_UPDATE', updated);
        return res.json(claimFor(req.user, updated));
    }

    const item = isId(req.body.item_id) ? await Item.findById(req.body.item_id).lean() : null;
    if (!item || statusOf(item) !== 'approved') {
        return res.status(400).json({ error: 'That item is not available to claim.' });
    }

    const claim = {
        _id: id,
        item_id: item._id,
        claimant_name: cleanText(req.body.claimant_name, 80),
        claimant_email: cleanEmail(req.body.claimant_email),
        message: cleanText(req.body.message, 2000),
        image: cleanImage(req.body.image),
        status: 'pending',
        created_at: new Date().toISOString(),
        created_by: req.user?._id || 'guest',
        owner_id: req.user?._id || null
    };
    if (!claim.claimant_name || !claim.claimant_email) {
        return res.status(400).json({ error: 'Your name and a valid email are required.' });
    }

    const created = (await Claim.create(claim)).toObject();
    await auditClaim(req, 'CLAIM_CREATE', created);
    await notifyReporter(item);
    return res.status(201).json(claimFor(req.user, created));
};

/** Staff can remove any claim. A student can withdraw their own until it is approved. */
exports.deleteClaim = async (req, res) => {
    const claim = isId(req.params.id) ? await Claim.findById(req.params.id).lean() : null;
    const isAdmin = req.user.role === 'admin';
    // Same reply for "missing" and "not yours", so claim IDs cannot be probed.
    if (!claim || (!isAdmin && !ownsClaim(req.user, claim))) return res.status(404).json({ error: 'Claim not found.' });
    if (!isAdmin && statusOf(claim) === 'approved') {
        return res.status(409).json({ error: 'This claim is already approved. Please contact the office.' });
    }

    await Claim.deleteOne({ _id: claim._id });
    await auditClaim(req, 'CLAIM_DELETE', claim);
    return res.json({ message: 'Claim deleted successfully.' });
};
