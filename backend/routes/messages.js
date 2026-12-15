const express = require('express');
const messages = require('../controllers/messageController');
const { requireUser } = require('../middleware/auth');
const { limitByIp, MINUTE } = require('../utils/throttle');

const router = express.Router();

router.get('/', requireUser, messages.getMyMessages);
router.post('/', limitByIp('messages', 100, 60 * MINUTE), messages.createMessage);

module.exports = router;
