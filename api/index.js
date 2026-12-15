// Vercel sends every /api/* request here (see vercel.json).
require('dotenv').config();

module.exports = require('../backend/app');
