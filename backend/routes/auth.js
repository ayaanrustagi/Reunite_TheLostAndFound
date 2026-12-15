const express = require('express');
const auth = require('../controllers/authController');
const { requireUser } = require('../middleware/auth');
const { limitByIp, MINUTE } = require('../utils/throttle');

const router = express.Router();
const authLimit = limitByIp('auth', 300, 15 * MINUTE);

router.get('/options', auth.getOptions);
router.get('/me', requireUser, auth.getMe);
router.post('/logout', auth.logout);
router.post('/login', authLimit, auth.login);
router.post('/code', authLimit, auth.requestCode);
router.post('/login-code', authLimit, auth.loginWithCode);
router.post('/register', authLimit, auth.register);

module.exports = router;
