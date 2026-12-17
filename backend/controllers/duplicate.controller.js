// backend/controllers/duplicate.controller.js
// SRS 4.6 AI Duplicate Candidate Detection (HR Admin only):
//   REQ-37 list flagged duplicates          GET  /api/duplicates?status=OPEN
//   REQ-38 two applications side by side    GET  /api/duplicates/:id
//   REQ-39 merge / discard / dismiss + log  POST /api/duplicates/:id/resolve
//   retry / check old data                  POST /api/duplicates/scan
const { pool } = require('../config/db');
const { logAudit } = require('../utils/audit');
const { scanAll, normCnic, normPhone, normEmail, normName } = require('../utils/duplicates');

const STATUSES = ['OPEN', 'MERGED', 'DISCARDED', 'DISMISSED'];
const ACTIONS = { MERGE: 'MERGED', DISCARD: 'DISCARDED', DISMISS: 'DISMISSED' };
const IDENTITY_KEYS = ['full_name', 'email', 'phone', 'cnic', 'city'];

const toInt = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const formatCnic = (c) => (c && c.length === 13 ? `${c.slice(0, 5)}-${c.slice(5, 12)}-${c.slice(12)}` : c);

// One side of the comparison: candidate, vacancy, score and all answers
async function loadSide(db, applicationId) {
  const { rows } = await db.query(
    `SELECT a.application_id, a.vacancy_id, a.stage, a.is_active, a.submitted_at, a.review_decision,
            v.title AS vacancy_title, u.user_id AS candidate_id, u.full_name, u.email, u.profile_picture_url,
            p.cnic, p.phone, p.city,
            s.fulfilment_pct::float AS score, COALESCE(s.final_match_tag, s.ai_match_tag) AS match_tag
       FROM application a
       JOIN vacancy v ON v.vacancy_id = a.vacancy_id
       JOIN users u ON u.user_id = a.candidate_id
       LEFT JOIN candidate_profile p ON p.user_id = u.user_id
       LEFT JOIN ai_score s ON s.application_id = a.application_id AND s.is_current AND s.eval_status = 'EVALUATED'
      WHERE a.application_id = $1`,
    [applicationId]
  );
  const app = rows[0];
  if (!app) return null;
  app.cnic = formatCnic(app.cnic);
  const answers = await db.query(
    `SELECT f.field_id, f.field_key, f.label, f.section, f.display_order, ans.answer_value
       FROM form_field f
       LEFT JOIN application_answer ans ON ans.field_id = f.field_id AND ans.application_id = $1
      WHERE f.vacancy_id = $2
      ORDER BY f.display_order, f.field_id`,
    [applicationId, app.vacancy_id]
  );
  app.answers = answers.rows;
  return app;
}

const answerOf = (side, key) => side.answers.find((x) => x.field_key === key)?.answer_value || null;
const NORMALIZE = { cnic: normCnic, phone: normPhone, email: normEmail, full_name: normName };
const same = (key, x, y) => {
  if (!x || !y) return false;
  const n = NORMALIZE[key] || ((s) => String(s).trim().toLowerCase());
  const a = n(x);
  return Boolean(a) && a === n(y);
};

// Rows for the side-by-side table, with matching fields marked
function buildRows(a, b) {
  const rows = [
    { label: 'Full name', key: 'full_name', left: answerOf(a, 'full_name') || a.full_name, right: answerOf(b, 'full_name') || b.full_name },
    { label: 'Account email', key: 'email', left: a.email, right: b.email },
    { label: 'Email (form)', key: 'email', left: answerOf(a, 'email'), right: answerOf(b, 'email') },
    { label: 'CNIC', key: 'cnic', left: a.cnic || answerOf(a, 'cnic'), right: b.cnic || answerOf(b, 'cnic') },
    { label: 'Phone', key: 'phone', left: answerOf(a, 'phone') || a.phone, right: answerOf(b, 'phone') || b.phone },
    { label: 'City', key: 'city', left: answerOf(a, 'city') || a.city, right: answerOf(b, 'city') || b.city },
  ].map((r) => ({ ...r, match: same(r.key, r.left, r.right) }));

  // Same vacancy = same form, so every answer can be compared line by line
  if (a.vacancy_id === b.vacancy_id) {
    a.answers
      .filter((q) => !IDENTITY_KEYS.includes(q.field_key))
      .forEach((q) => {
        const other = b.answers.find((x) => x.field_id === q.field_id)?.answer_value || null;
        rows.push({ label: q.label, key: q.field_key, section: q.section, left: q.answer_value, right: other, match: same(null, q.answer_value, other) });
      });
  }
  return rows;
}

// GET /api/duplicates?status=OPEN
async function listFlags(req, res) {
  const status = STATUSES.includes(String(req.query.status || 'OPEN').toUpperCase()) ? String(req.query.status || 'OPEN').toUpperCase() : 'OPEN';
  try {
    const [list, counts] = await Promise.all([
      pool.query(
        `SELECT f.flag_id, f.match_reason, f.similarity::float AS similarity, f.status, f.resolved_at,
                r.full_name AS resolved_by_name,
                a1.application_id AS a_id, u1.full_name AS a_name, u1.profile_picture_url AS a_picture,
                v1.title AS a_vacancy, a1.submitted_at AS a_submitted, a1.is_active AS a_active,
                a2.application_id AS b_id, u2.full_name AS b_name, u2.profile_picture_url AS b_picture,
                v2.title AS b_vacancy, a2.submitted_at AS b_submitted, a2.is_active AS b_active
           FROM duplicate_flag f
           JOIN application a1 ON a1.application_id = f.application_id
           JOIN users u1 ON u1.user_id = a1.candidate_id
           JOIN vacancy v1 ON v1.vacancy_id = a1.vacancy_id
           JOIN application a2 ON a2.application_id = f.matched_application_id
           JOIN users u2 ON u2.user_id = a2.candidate_id
           JOIN vacancy v2 ON v2.vacancy_id = a2.vacancy_id
           LEFT JOIN users r ON r.user_id = f.resolved_by
          WHERE f.status = $1
          ORDER BY COALESCE(f.resolved_at, GREATEST(a1.submitted_at, a2.submitted_at)) DESC, f.flag_id DESC
          LIMIT 100`,
        [status]
      ),
      pool.query(`SELECT status::text AS status, COUNT(*)::int AS count FROM duplicate_flag GROUP BY status`),
    ]);
    const c = Object.fromEntries(counts.rows.map((r) => [r.status, r.count]));
    return res.json({ flags: list.rows, counts: Object.fromEntries(STATUSES.map((s) => [s, c[s] || 0])) });
  } catch (err) {
    console.error('listFlags:', err);
    return res.status(500).json({ message: 'Unable to load flagged duplicates. Please refresh.' });
  }
}

// GET /api/duplicates/:id   (REQ-38)
async function getFlag(req, res) {
  const id = toInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Flag not found.' });
  try {
    const { rows } = await pool.query(
      `SELECT f.flag_id, f.application_id, f.matched_application_id, f.match_reason,
              f.similarity::float AS similarity, f.status, f.resolved_at, r.full_name AS resolved_by_name
         FROM duplicate_flag f LEFT JOIN users r ON r.user_id = f.resolved_by
        WHERE f.flag_id = $1`,
      [id]
    );
    const flag = rows[0];
    if (!flag) return res.status(404).json({ message: 'Flag not found.' });
    const [left, right] = await Promise.all([loadSide(pool, flag.application_id), loadSide(pool, flag.matched_application_id)]);
    const strip = ({ answers, ...rest }) => rest;
    return res.json({
      flag,
      left: strip(left),
      right: strip(right),
      same_vacancy: left.vacancy_id === right.vacancy_id,
      rows: buildRows(left, right),
    });
  } catch (err) {
    console.error('getFlag:', err);
    return res.status(500).json({ message: 'Unable to load this flag. Please refresh.' });
  }
}

// POST /api/duplicates/:id/resolve   Body: { action: 'MERGE'|'DISCARD'|'DISMISS', keep_application_id }
//   DISMISS  not the same person: flag closed, both applications stay active
//   DISCARD  same person: the other application is made inactive
//   MERGE    same person: the other application is made inactive and its referral moves to the kept one
async function resolveFlag(req, res) {
  const id = toInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Flag not found.' });
  const action = String(req.body?.action || '').toUpperCase();
  if (!ACTIONS[action]) return res.status(400).json({ message: 'Choose Merge, Discard or Dismiss.' });
  const keepId = toInt(req.body?.keep_application_id);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM duplicate_flag WHERE flag_id = $1 FOR UPDATE', [id]);
    const flag = rows[0];
    if (!flag) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Flag not found.' });
    }
    if (flag.status !== 'OPEN') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This flag has already been resolved.' });
    }

    const pair = [flag.application_id, flag.matched_application_id];
    let message = 'Flag dismissed. Both applications stay active.';
    let note = 'Not a duplicate';

    if (action !== 'DISMISS') {
      if (!pair.includes(keepId)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'Choose which application to keep.' });
      }
      const dropId = pair.find((x) => x !== keepId);
      await client.query('UPDATE application SET is_active = false, updated_at = now() WHERE application_id = $1', [dropId]);

      if (action === 'MERGE') {
        // Keep the referral if only the removed application had one
        await client.query(
          `UPDATE referral SET application_id = $1, updated_at = now()
            WHERE application_id = $2 AND NOT EXISTS (SELECT 1 FROM referral WHERE application_id = $1)`,
          [keepId, dropId]
        );
      }
      // Other open flags of the removed application no longer matter
      await client.query(
        `UPDATE duplicate_flag SET status = 'DISMISSED', resolved_by = $1, resolved_at = now()
          WHERE status = 'OPEN' AND flag_id <> $2 AND (application_id = $3 OR matched_application_id = $3)`,
        [req.user.user_id, id, dropId]
      );
      const verb = action === 'MERGE' ? 'merged into' : 'discarded, kept';
      note = `Ref No. ${dropId} ${verb} Ref No. ${keepId}`;
      message = action === 'MERGE'
        ? `Merged. Ref No. ${keepId} is kept and Ref No. ${dropId} is now inactive.`
        : `Discarded. Ref No. ${dropId} is now inactive.`;
    }

    await client.query(
      'UPDATE duplicate_flag SET status = $1, resolved_by = $2, resolved_at = now() WHERE flag_id = $3',
      [ACTIONS[action], req.user.user_id, id]
    );
    for (const appId of pair) {
      await logAudit(client, req.user.user_id, 'application', appId, `DUPLICATE_${ACTIONS[action]}`, note);
    }
    await client.query('COMMIT');
    return res.json({ message });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('resolveFlag:', err);
    return res.status(500).json({ message: 'Unable to resolve this flag. Please try again.' });
  } finally {
    client.release();
  }
}

// POST /api/duplicates/scan   check all active applications again
async function scan(req, res) {
  try {
    const result = await scanAll();
    await logAudit(pool, req.user.user_id, 'duplicate_flag', null, 'DUPLICATE_SCAN', `${result.checked} checked, ${result.created} new`);
    return res.json({
      message: result.created
        ? `${result.created} new possible duplicate(s) found in ${result.checked} applications.`
        : `No new duplicates found in ${result.checked} applications.`,
      ...result,
    });
  } catch (err) {
    console.error('scanDuplicates:', err);
    return res.status(500).json({ message: 'Unable to run the duplicate check. Please try again.' });
  }
}

module.exports = { listFlags, getFlag, resolveFlag, scan };
