const connectDB = require('../db');
const BoxStatus = require('../models/BoxStatus');
const { logAudit } = require('../utils/auditLogger');
const { sendBoxFullAlert } = require('../utils/mailer');
const { safeEqual } = require('../utils/session');
const { cleanText, cleanNumber, isId } = require('../utils/validate');

const ALERT_THRESHOLD = Number(process.env.BOX_ALERT_THRESHOLD) || 75; // percent
const ALERT_COOLDOWN_MS = (Number(process.env.BOX_ALERT_COOLDOWN_HOURS) || 4) * 60 * 60 * 1000;
const HISTORY_LIMIT = 200; // keep the sparkline data bounded

exports.getBoxStatus = async (req, res) => {
    try {
        await connectDB();
        const boxes = await BoxStatus.find({}).sort({ updatedAt: -1 }).lean();
        res.json(boxes.map(box => ({
            deviceId: cleanText(box.deviceId, 64),
            fillPercent: cleanNumber(box.fillPercent, 0, 100) ?? 0,
            location: cleanText(box.location, 120),
            updatedAt: box.updatedAt
        })));
    } catch (err) {
        console.error('Box status read failed:', err);
        res.status(500).json({ error: 'Failed to load sensor data.' });
    }
};

exports.postBoxStatus = async (req, res) => {
    try {
        await connectDB();
        const { deviceId, fillPercent } = req.body;
        const location = cleanText(req.body.location, 120);

        if (!isId(deviceId) || !Number.isFinite(Number(fillPercent))) {
            return res.status(400).json({ error: 'deviceId and fillPercent are required' });
        }

        const clamped = Math.max(0, Math.min(100, Number(fillPercent)));
        const existing = await BoxStatus.findOne({ deviceId });

        const history = existing?.history || [];
        history.push({ fillPercent: clamped, recordedAt: new Date() });
        if (history.length > HISTORY_LIMIT) history.shift();

        const updated = await BoxStatus.findOneAndUpdate(
            { deviceId },
            {
                deviceId,
                fillPercent: clamped,
                location: location || existing?.location || '',
                updatedAt: new Date(),
                history
            },
            { upsert: true, returnDocument: 'after' }
        );

        // Threshold alert with cooldown so a hovering-near-full box doesn't spam email.
        const hoursSinceAlert = updated.lastAlertAt
            ? (Date.now() - new Date(updated.lastAlertAt).getTime())
            : Infinity;

        if (clamped >= ALERT_THRESHOLD && hoursSinceAlert > ALERT_COOLDOWN_MS) {
            const result = await sendBoxFullAlert({ deviceId, fillPercent: clamped, location: updated.location });

            await BoxStatus.updateOne({ deviceId }, { lastAlertAt: new Date() });

            await logAudit({
                userId: 'system',
                userEmail: 'sensor@reunite',
                action: 'BOX_ALERT_TRIGGERED',
                resourceType: 'BoxStatus',
                resourceId: deviceId,
                details: { fillPercent: clamped, emailSent: result.sent }
            });
        }

        res.json({ ok: true, deviceId, fillPercent: clamped });
    } catch (err) {
        console.error('Box status write failed:', err);
        res.status(500).json({ error: 'Failed to save reading.' });
    }
};

/**
 * Only a box holding SENSOR_KEY may report readings. Without a key set, readings
 * are refused, because anyone could otherwise fake a full box and trigger alerts.
 */
exports.requireSensorKey = (req, res, next) => {
    const key = process.env.SENSOR_KEY;
    if (!key) return res.status(503).json({ error: 'Sensor reporting is not configured.' });
    if (!safeEqual(req.headers['x-sensor-key'] || '', key)) return res.status(401).json({ error: 'Invalid sensor key.' });
    return next();
};
