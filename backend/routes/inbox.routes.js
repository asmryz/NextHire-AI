// backend/routes/inbox.routes.js
// Owner: Shivani
// HR Admin only. Mounted at /api/inbox in server.js.
const express = require('express');
const inbox = require('../controllers/inbox.controller');
const { verifyToken, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(verifyToken, requireRole('HR_ADMIN'));

router.get('/', inbox.listInbox);
router.get('/analytics', inbox.analytics);        // HR dashboard charts
router.get('/vacancies', inbox.inboxVacancies);
router.get('/:id', inbox.getApplication);
router.put('/:id/referral', inbox.saveReferral);   // mark as referred by an employee
router.delete('/:id/referral', inbox.removeReferral);
router.put('/:id/tag', inbox.overrideTag);         // SRS 4.7: HR changes the AI match tag
router.put('/:id/decision', inbox.setDecision);    // SRS 4.7: Keep / Drop

module.exports = router;
