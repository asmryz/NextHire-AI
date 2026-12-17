// backend/routes/duplicate.routes.js
// SRS 4.6 Duplicate detection. HR Admin only. Mounted at /api/duplicates in server.js.
const express = require('express');
const dup = require('../controllers/duplicate.controller');
const { verifyToken, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(verifyToken, requireRole('HR_ADMIN'));

router.get('/', dup.listFlags);              // ?status=OPEN|MERGED|DISCARDED|DISMISSED
router.post('/scan', dup.scan);              // re-check all active applications
router.get('/:id', dup.getFlag);             // two applications side by side
router.post('/:id/resolve', dup.resolveFlag); // { action: MERGE|DISCARD|DISMISS, keep_application_id }

module.exports = router;
