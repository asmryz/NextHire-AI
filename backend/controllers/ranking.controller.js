// backend/controllers/ranking.controller.js
// SRS 4.5 REQ-34: show HR the ranked list of a vacancy with a per-requirement score breakdown.
//   GET /api/ranking/:vacancyId
// Rank order is defined in utils/ranking.js (tag, then missed must-haves, then fulfilment %), so HR's tag change
// and Keep/Drop show at once. The n8n rank_no column is no longer used.
const { pool } = require('../config/db');
const { RANK_ORDER, MANDATORY_MISSED } = require('../utils/ranking');

const toInt = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

async function vacancyRanking(req, res) {
  const id = toInt(req.params.vacancyId);
  if (!id) return res.status(404).json({ message: 'Vacancy not found.' });
  try {
    const vac = await pool.query(
      `SELECT v.vacancy_id, v.title, v.status, v.location, d.name AS department,
              to_char(v.end_date, 'YYYY-MM-DD') AS end_date
         FROM vacancy v JOIN department d ON d.department_id = v.department_id
        WHERE v.vacancy_id = $1`,
      [id]
    );
    if (!vac.rows.length) return res.status(404).json({ message: 'Vacancy not found.' });

    const [requirements, candidates, details] = await Promise.all([
      pool.query(
        `SELECT requirement_id, req_type, name, min_value, is_mandatory, weightage::float AS weightage
           FROM vacancy_requirement WHERE vacancy_id = $1 ORDER BY is_mandatory DESC, requirement_id`,
        [id]
      ),
      // Active applications only; evaluated ones by rank, then those still pending
      pool.query(
        `SELECT a.application_id, a.stage, a.review_decision, a.submitted_at,
                u.full_name, u.email, u.profile_picture_url,
                s.score_id, s.fulfilment_pct::float AS score,
                CASE WHEN s.score_id IS NOT NULL
                     THEN RANK() OVER (PARTITION BY (s.score_id IS NULL) ORDER BY ${RANK_ORDER})::int END AS rank_no,
                s.ai_match_tag, s.final_match_tag, COALESCE(s.final_match_tag, s.ai_match_tag) AS match_tag,
                CASE WHEN s.score_id IS NOT NULL THEN ${MANDATORY_MISSED}::int END AS mandatory_missed,
                EXISTS (SELECT 1 FROM referral r WHERE r.application_id = a.application_id) AS referred,
                EXISTS (SELECT 1 FROM duplicate_flag f WHERE f.status = 'OPEN'
                         AND (f.application_id = a.application_id OR f.matched_application_id = a.application_id)) AS possible_duplicate
           FROM application a
           JOIN users u ON u.user_id = a.candidate_id
           LEFT JOIN ai_score s ON s.application_id = a.application_id AND s.is_current AND s.eval_status = 'EVALUATED'
          WHERE a.vacancy_id = $1 AND a.is_active
          ORDER BY (s.score_id IS NULL), ${RANK_ORDER} NULLS LAST, a.submitted_at`,
        [id]
      ),
      pool.query(
        `SELECT sd.score_id, sd.requirement_id, sd.is_met, sd.matched_value, sd.weight_awarded::float AS weight_awarded
           FROM score_detail sd
           JOIN ai_score s ON s.score_id = sd.score_id AND s.is_current AND s.eval_status = 'EVALUATED'
           JOIN application a ON a.application_id = s.application_id
          WHERE a.vacancy_id = $1 AND a.is_active`,
        [id]
      ),
    ]);

    const byScore = {};
    details.rows.forEach((d) => {
      (byScore[d.score_id] ||= {})[d.requirement_id] = { is_met: d.is_met, matched_value: d.matched_value, weight_awarded: d.weight_awarded };
    });

    const ranked = [];
    const pending = [];
    candidates.rows.forEach(({ score_id, ...c }) => {
      if (score_id) ranked.push({ ...c, breakdown: byScore[score_id] || {} });
      else pending.push(c);
    });

    const count = (tag) => ranked.filter((c) => c.match_tag === tag).length;
    return res.json({
      vacancy: vac.rows[0],
      requirements: requirements.rows,
      ranked,
      pending,
      summary: {
        total: ranked.length + pending.length,
        evaluated: ranked.length,
        strong: count('STRONG'),
        possible: count('POSSIBLE'),
        not_a_fit: count('NOT_A_FIT'),
        kept: candidates.rows.filter((c) => c.review_decision === 'KEEP').length,
      },
    });
  } catch (err) {
    console.error('vacancyRanking:', err);
    return res.status(500).json({ message: 'Unable to load the ranking. Please refresh.' });
  }
}

module.exports = { vacancyRanking };
