// backend/utils/ranking.js
// How candidates of one vacancy are ranked (Ranking page and application detail):
//   1. Dropped by HR go last
//   2. Match tag (HR's tag if changed, else the AI tag): Strong -> Possible -> Not a Fit
//   3. Higher fulfilment % first; equal tag and % share the same rank
// Use inside a query that has application "a" joined to its current evaluated ai_score "s".
const RANK_ORDER = `(a.review_decision = 'DROP'),
  CASE COALESCE(s.final_match_tag, s.ai_match_tag) WHEN 'STRONG' THEN 1 WHEN 'POSSIBLE' THEN 2 ELSE 3 END,
  s.fulfilment_pct DESC`;

module.exports = { RANK_ORDER };
