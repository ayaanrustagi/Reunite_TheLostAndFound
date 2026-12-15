const express = require('express');
const claims = require('../controllers/claimController');
const { requireUser } = require('../middleware/auth');
const { limitByIp, MINUTE } = require('../utils/throttle');

const router = express.Router();

router.get('/', claims.getAllClaims);
router.post('/', limitByIp('claims', 200, 60 * MINUTE), claims.upsertClaim);
router.delete('/:id', requireUser, claims.deleteClaim);

module.exports = router;
