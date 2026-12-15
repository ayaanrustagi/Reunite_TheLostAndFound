const express = require('express');
const sensors = require('../controllers/sensorController');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.get('/box-status', requireAdmin, sensors.getBoxStatus);
router.post('/box-status', sensors.requireSensorKey, sensors.postBoxStatus);

module.exports = router;
