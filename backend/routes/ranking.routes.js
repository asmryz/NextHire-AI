// backend/routes/ranking.routes.js
// SRS 4.5 REQ-34 ranked candidates. HR Admin only. Mounted at /api/ranking in server.js.
const express = require('express');
const { vacancyRanking } = require('../controllers/ranking.controller');
const { verifyToken, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(verifyToken, requireRole('HR_ADMIN'));

router.get('/:vacancyId', vacancyRanking);

module.exports = router;
