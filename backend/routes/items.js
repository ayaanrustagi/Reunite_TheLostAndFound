const express = require('express');
const items = require('../controllers/itemController');
const { requireAdmin } = require('../middleware/auth');
const { limitByIp, MINUTE } = require('../utils/throttle');

const router = express.Router();

router.get('/', items.getAllItems);
router.post('/', limitByIp('items', 200, 60 * MINUTE), items.upsertItem);
router.delete('/:id', requireAdmin, items.deleteItem);

module.exports = router;
