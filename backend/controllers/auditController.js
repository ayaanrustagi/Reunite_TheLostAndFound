/**
 * @file auditController.js
 * @description Recent activity for the staff dashboard.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

const AuditLog = require('../models/AuditLog');
const { auditView } = require('../utils/serialize');

const PAGE_SIZE = 100;

exports.getAuditLogs = async (req, res) => {
    const logs = await AuditLog.find({}).sort({ timestamp: -1 }).limit(PAGE_SIZE).lean();
    res.json(logs.map(auditView));
};
