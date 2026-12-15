const express = require('express');
const audit = require('../controllers/auditController');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAdmin, audit.getAuditLogs);

module.exports = router;
