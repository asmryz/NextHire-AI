// backend/utils/vacancyStatus.js
// A vacancy whose end date has passed is closed automatically, so HR sees "Closed" (not "Open")
// and the candidate's application to it no longer blocks applying elsewhere.
const { pool } = require('../config/db');
const { logAudit } = require('./audit');

async function closeEndedVacancies(db = pool) {
  const { rows } = await db.query(
    `UPDATE vacancy SET status = 'CLOSED', closed_at = COALESCE(closed_at, now())
      WHERE status = 'OPEN' AND end_date < CURRENT_DATE
      RETURNING vacancy_id, title`
  );
  for (const v of rows) await logAudit(db, null, 'vacancy', v.vacancy_id, 'AUTO_CLOSE', `${v.title}: end date passed`);
  if (rows.length) console.log(`Vacancies closed (end date passed): ${rows.map((v) => v.title).join(', ')}`);
  return rows.length;
}

// An application still blocks a new one while its vacancy accepts applications,
// or while the candidate is further along (shortlisted, interview, offer).
// Use with application "a" joined to its vacancy "v".
const STILL_ACTIVE = `a.is_active AND (
     a.stage IN ('SHORTLISTED', 'INTERVIEW', 'OFFER')
  OR (a.stage = 'APPLIED' AND v.status = 'OPEN' AND (v.end_date IS NULL OR v.end_date >= CURRENT_DATE)))`;

module.exports = { closeEndedVacancies, STILL_ACTIVE };
