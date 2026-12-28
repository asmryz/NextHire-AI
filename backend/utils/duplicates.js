// backend/utils/duplicates.js
// SRS 4.6 (REQ-36, REQ-37): compare a new application with existing ones and flag likely duplicates.
//   1. Exact match on CNIC, email or phone number (form answers + account + profile)
//   2. Same name AND very similar answers on the same vacancy (word overlap, Jaccard >= 85%)
// Only applications of DIFFERENT candidate accounts are compared (one account cannot apply twice anyway).
// A pair is flagged only once (in either order). Failures never block an application.
const { pool } = require('../config/db');

const SIMILAR_AT = 0.85;            // 85% of words in common
const MIN_WORDS = 8;                // too few words = not enough to compare
const PERSONAL_KEYS = ['full_name', 'email', 'phone', 'cnic', 'gender', 'city', 'cover_note'];

const digits = (v) => String(v || '').replace(/\D/g, '');
const normCnic = (v) => {
  const d = digits(v);
  return d.length === 13 ? d : null;
};
const normPhone = (v) => {
  let d = digits(v);
  if (d.startsWith('92') && d.length === 12) d = `0${d.slice(2)}`; // +92 300... -> 0300...
  return d.length >= 10 ? d : null;
};
const normEmail = (v) => {
  const e = String(v || '').trim().toLowerCase();
  return e.includes('@') ? e : null;
};
const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim() || null;
const words = (text) => new Set(String(text || '').toLowerCase().split(/[^a-z0-9+#.]+/).filter((w) => w.length > 1));

function jaccard(a, b) {
  if (a.size < MIN_WORDS || b.size < MIN_WORDS) return 0;
  let common = 0;
  a.forEach((w) => { if (b.has(w)) common += 1; });
  return common / (a.size + b.size - common);
}

// Everything needed to compare one application
async function loadFingerprint(db, applicationId) {
  const { rows } = await db.query(
    `SELECT a.application_id, a.vacancy_id, a.candidate_id, a.is_active,
            u.full_name, u.email AS account_email, p.cnic AS profile_cnic, p.phone AS profile_phone,
            COALESCE(json_agg(json_build_object('key', f.field_key, 'value', ans.answer_value))
                     FILTER (WHERE ans.answer_value IS NOT NULL), '[]') AS answers
       FROM application a
       JOIN users u ON u.user_id = a.candidate_id
       LEFT JOIN candidate_profile p ON p.user_id = a.candidate_id
       LEFT JOIN application_answer ans ON ans.application_id = a.application_id
       LEFT JOIN form_field f ON f.field_id = ans.field_id
      WHERE a.application_id = $1
      GROUP BY a.application_id, u.user_id, p.profile_id`, // group by the primary key, so p.cnic / p.phone may be selected
    [applicationId]
  );
  const r = rows[0];
  if (!r) return null;
  const byKey = (k) => r.answers.filter((x) => x.key === k).map((x) => x.value);
  return {
    application_id: r.application_id,
    vacancy_id: r.vacancy_id,
    candidate_id: r.candidate_id,
    is_active: r.is_active,
    name: normName(byKey('full_name')[0] || r.full_name),
    cnic: new Set([r.profile_cnic, ...byKey('cnic')].map(normCnic).filter(Boolean)),
    email: new Set([r.account_email, ...byKey('email')].map(normEmail).filter(Boolean)),
    phone: new Set([r.profile_phone, ...byKey('phone')].map(normPhone).filter(Boolean)),
    words: words(r.answers.filter((x) => !PERSONAL_KEYS.includes(x.key)).map((x) => x.value).join(' ')),
  };
}

const overlaps = (a, b) => [...a].some((x) => b.has(x));

// Why two applications look like the same person, or null
function compare(a, b) {
  const reasons = [];
  if (overlaps(a.cnic, b.cnic)) reasons.push('Same CNIC');
  if (overlaps(a.email, b.email)) reasons.push('Same email');
  if (overlaps(a.phone, b.phone)) reasons.push('Same phone');
  let similarity = null;
  if (a.vacancy_id === b.vacancy_id) {
    similarity = jaccard(a.words, b.words);
    if (a.name && a.name === b.name && similarity >= SIMILAR_AT) {
      reasons.push(`Same name, ${Math.round(similarity * 100)}% similar answers`);
    }
  }
  if (!reasons.length) return null;
  return { reason: reasons.join(', ').slice(0, 100), similarity: similarity === null ? null : Math.round(similarity * 10000) / 100 };
}

// Check one application against all other active applications. Returns the number of new flags.
async function checkDuplicates(applicationId, db = pool) {
  const me = await loadFingerprint(db, applicationId);
  if (!me || !me.is_active) return 0;

  const { rows: others } = await db.query(
    `SELECT a.application_id FROM application a
      WHERE a.application_id <> $1 AND a.candidate_id <> $2 AND a.is_active
        AND NOT EXISTS (SELECT 1 FROM duplicate_flag f
                         WHERE (f.application_id = $1 AND f.matched_application_id = a.application_id)
                            OR (f.application_id = a.application_id AND f.matched_application_id = $1))`,
    [applicationId, me.candidate_id]
  );

  let created = 0;
  for (const o of others) {
    const other = await loadFingerprint(db, o.application_id);
    const match = other && compare(me, other);
    if (!match) continue;
    await db.query(
      `INSERT INTO duplicate_flag (application_id, matched_application_id, match_reason, similarity)
       VALUES ($1, $2, $3, $4)`,
      [applicationId, o.application_id, match.reason, match.similarity]
    );
    await db.query(
      `INSERT INTO audit_log (user_id, entity_type, entity_id, action, details) VALUES
         (NULL, 'application', $1, 'DUPLICATE_FLAGGED', $3),
         (NULL, 'application', $2, 'DUPLICATE_FLAGGED', $4)`,
      [applicationId, o.application_id, `Looks like Ref No. ${o.application_id}: ${match.reason}`,
       `Looks like Ref No. ${applicationId}: ${match.reason}`]
    );
    created += 1;
  }
  if (created) console.log(`Duplicates: application #${applicationId} flagged against ${created} application(s).`);
  return created;
}

// Called after an application is saved: runs in the background, never throws
function checkDuplicatesInBackground(applicationId) {
  checkDuplicates(applicationId).catch((err) =>
    console.error(`Duplicate check failed for application #${applicationId} (HR can run "Re-check" later):`, err.message)
  );
}

// Re-check every active application (HR "Re-check now" button; also the retry for failed checks)
async function scanAll() {
  const { rows } = await pool.query('SELECT application_id FROM application WHERE is_active ORDER BY application_id');
  let created = 0;
  for (const r of rows) created += await checkDuplicates(r.application_id);
  return { checked: rows.length, created };
}

module.exports = { checkDuplicates, checkDuplicatesInBackground, scanAll, normCnic, normPhone, normEmail, normName, compare };
