// backend/utils/ranking.js
// How candidates of one vacancy are ranked (Ranking page and application detail):
//   1. Dropped by HR go last
//   2. Match tag (HR's tag if changed, else the AI tag): Strong -> Possible -> Not a Fit
//   3. Fewer missed mandatory (must-have) requirements first, so at equal % the candidate
//      who meets every must-have is ahead of one who misses a must-have
//   4. Higher fulfilment % first
// Candidates equal on all four share the same rank.
// Use inside a query that has application "a" joined to its current evaluated ai_score "s".

// Mandatory requirements of the vacancy that this score does not mark as met
const MANDATORY_MISSED = `(SELECT COUNT(*) FROM vacancy_requirement vr
   WHERE vr.vacancy_id = a.vacancy_id AND vr.is_mandatory
     AND NOT EXISTS (SELECT 1 FROM score_detail sd
                      WHERE sd.score_id = s.score_id AND sd.requirement_id = vr.requirement_id AND sd.is_met))`;

const RANK_ORDER = `(a.review_decision = 'DROP'),
  CASE COALESCE(s.final_match_tag, s.ai_match_tag) WHEN 'STRONG' THEN 1 WHEN 'POSSIBLE' THEN 2 ELSE 3 END,
  ${MANDATORY_MISSED},
  s.fulfilment_pct DESC`;

module.exports = { RANK_ORDER, MANDATORY_MISSED };
