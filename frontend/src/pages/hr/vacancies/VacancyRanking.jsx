// frontend/src/pages/hr/vacancies/VacancyRanking.jsx
// Owner: Aarian
// SRS 4.5 REQ-34: ranked list of one vacancy's candidates with a per-requirement breakdown (✓ / ✗).
//   GET /api/ranking/:vacancyId      Route: /hr/vacancies/:id/ranking
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { getErrorMessage } from '../../../services/api';
import { Alert, Avatar, Badge, Card, PageHeader, Select, Spinner } from '../../../components/ui';

const TAG_FILTERS = [
  { value: 'STRONG', label: 'Strong Match' },
  { value: 'POSSIBLE', label: 'Possible Match' },
  { value: 'NOT_A_FIT', label: 'Not a Fit' },
];
const DECISION_FILTERS = [
  { value: 'KEEP', label: 'Kept' },
  { value: 'DROP', label: 'Dropped' },
  { value: 'PENDING', label: 'No decision yet' },
];
const TYPE = { SKILL: 'Skill', EXPERIENCE: 'Experience', QUALIFICATION: 'Qualification', CERTIFICATION: 'Certification' };
const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function Stat({ label, value, tone = 'text-brown' }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-0.5 font-heading text-2xl font-semibold ${tone}`}>{value}</p>
    </div>
  );
}

// Why two candidates with the same % are ranked apart
function MustHaves({ missed }) {
  return missed > 0
    ? <span className="text-xs font-medium text-danger">Missed {missed} must-have{missed > 1 ? 's' : ''}</span>
    : <span className="text-xs font-medium text-success">All must-haves met</span>;
}

function RankBadge({ rank }) {
  const top = rank === 1 ? 'bg-amber text-brown' : rank <= 3 ? 'bg-brown text-cream' : 'bg-cream-soft text-brown';
  return (
    <span className={`inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm font-bold ${top}`} aria-label={`Rank ${rank}`}>
      #{rank}
    </span>
  );
}

function Mark({ cell }) {
  if (!cell) return <span className="text-muted" aria-label="Not scored">–</span>;
  return cell.is_met ? (
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-success-soft font-bold text-success" title={cell.matched_value || 'Met'}>
      ✓<span className="sr-only">Met</span>
    </span>
  ) : (
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-danger-soft font-bold text-danger" title={cell.matched_value || 'Missed'}>
      ✗<span className="sr-only">Missed</span>
    </span>
  );
}

function Flags({ c }) {
  return (
    <>
      {c.final_match_tag && <Badge tone="neutral">Changed by HR</Badge>}
      {c.review_decision === 'KEEP' && <Badge tone="success">Kept</Badge>}
      {c.review_decision === 'DROP' && <Badge tone="danger">Dropped</Badge>}
      {c.referred && <Badge tone="dark">Referral</Badge>}
      {c.possible_duplicate && <Badge tone="danger">Possible duplicate</Badge>}
    </>
  );
}

export default function VacancyRanking() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tag, setTag] = useState('');
  const [decision, setDecision] = useState('');

  useEffect(() => {
    setData(null);
    setError('');
    api
      .get(`/ranking/${id}`)
      .then(({ data: d }) => setData(d))
      .catch((err) => setError(getErrorMessage(err)));
  }, [id]);

  const ranked = useMemo(
    () => (data?.ranked || []).filter((c) => (!tag || c.match_tag === tag) && (!decision || c.review_decision === decision)),
    [data, tag, decision]
  );

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <Alert type="error">{error}</Alert>
        <Link to="/hr/vacancies" className="font-medium underline">Back to vacancies</Link>
      </div>
    );
  }
  if (!data) return <div className="flex justify-center py-20 text-rust"><Spinner label="Loading ranking" /></div>;

  const { vacancy, requirements, pending, summary } = data;
  const hasMust = requirements.some((r) => r.is_mandatory);
  const filtered = Boolean(tag || decision);

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1280px] flex-col gap-5">
      <button
        type="button"
        onClick={() => navigate('/hr/vacancies')}
        className="inline-flex h-9 w-fit items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-sm font-medium text-brown transition-colors hover:border-amber hover:bg-cream-soft"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        Back to vacancies
      </button>

      <PageHeader
        title={`Ranking: ${vacancy.title}`}
        subtitle={`${vacancy.department}${vacancy.location ? ` · ${vacancy.location}` : ''} · closes ${fmtDate(vacancy.end_date)}`}
        actions={<Badge status={vacancy.status} />}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Applicants" value={summary.total} />
        <Stat label="Evaluated" value={summary.evaluated} />
        <Stat label="Strong" value={summary.strong} tone="text-success" />
        <Stat label="Possible" value={summary.possible} tone="text-rust" />
        <Stat label="Not a fit" value={summary.not_a_fit} tone="text-danger" />
        <Stat label="Kept by HR" value={summary.kept} />
      </div>

      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Select className="w-full sm:w-56" label="Match tag" placeholder="All tags" options={TAG_FILTERS} value={tag} onChange={(e) => setTag(e.target.value)} />
        <Select className="w-full sm:w-56" label="HR decision" placeholder="All decisions" options={DECISION_FILTERS} value={decision} onChange={(e) => setDecision(e.target.value)} />
        <p className="pb-2 text-sm italic text-muted sm:ml-auto">
          Ranked by match tag (Strong → Possible → Not a Fit, HR's tag if changed), then candidates who meet every
          must-have requirement, then fulfilment %. Dropped candidates go last. Hover ✓ / ✗ to see the candidate's answer.
        </p>
      </Card>

      {/* ---------------- Ranked candidates ---------------- */}
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        {ranked.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-base font-semibold">{filtered ? 'No candidates match these filters' : 'No evaluated candidates yet'}</p>
            {!filtered && <p className="mt-1 text-sm text-muted">Candidates appear here once the AI Agent has scored their applications.</p>}
          </div>
        ) : (
          <>
            {/* Phones and tablets: one card per candidate */}
            <ul className="divide-y divide-line lg:hidden">
              {ranked.map((c) => (
                <li key={c.application_id} className="flex flex-col gap-3 p-4">
                  <div className="flex items-center gap-3">
                    <RankBadge rank={c.rank_no || '–'} />
                    <Avatar name={c.full_name} src={c.profile_picture_url} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{c.full_name}</p>
                      <p className="text-xs text-muted">Ref No. {c.application_id}</p>
                    </div>
                    <span className="font-heading text-xl font-semibold">{Math.round(c.score)}%</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge status={c.match_tag} />
                    <Flags c={c} />
                  </div>
                  {hasMust && <MustHaves missed={c.mandatory_missed} />}
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {requirements.map((r) => (
                      <li key={r.requirement_id} className="flex items-center justify-between gap-2 rounded-lg bg-paper px-3 py-1.5 text-sm">
                        <span className="min-w-0 truncate">{r.name}{r.is_mandatory ? ' *' : ''}</span>
                        <Mark cell={c.breakdown[r.requirement_id]} />
                      </li>
                    ))}
                  </ul>
                  <Link to={`/hr/inbox/${c.application_id}`} className="inline-flex h-9 w-fit items-center rounded-lg border border-line-strong px-3 text-sm font-medium hover:border-amber hover:bg-cream-soft">
                    Open application
                  </Link>
                </li>
              ))}
            </ul>

            {/* Laptop: ranking table with one column per requirement */}
            <div className="relative hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-paper text-left align-bottom text-xs text-muted">
                    <th scope="col" className="px-3 py-3 font-medium uppercase tracking-[0.06em]">Rank</th>
                    <th scope="col" className="px-3 py-3 font-medium uppercase tracking-[0.06em]">Candidate</th>
                    <th scope="col" className="px-3 py-3 font-medium uppercase tracking-[0.06em]">Score</th>
                    {requirements.map((r) => (
                      <th key={r.requirement_id} scope="col" className="max-w-[120px] px-2 py-3 text-center font-medium" title={`${TYPE[r.req_type]}${r.min_value ? `, min ${r.min_value}` : ''}`}>
                        <span className="block truncate text-brown">{r.name}</span>
                        <span className="block font-normal">{r.weightage}%{r.is_mandatory ? ' · must' : ''}</span>
                      </th>
                    ))}
                    <th scope="col" className="px-3 py-3"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((c) => (
                    <tr key={c.application_id} className="border-t border-line align-middle transition-colors hover:bg-paper">
                      <td className="px-3 py-3"><RankBadge rank={c.rank_no || '–'} /></td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={c.full_name} src={c.profile_picture_url} size={36} />
                          <div className="min-w-0">
                            <p className="font-medium">{c.full_name}</p>
                            <div className="mt-1 flex flex-wrap gap-1"><Flags c={c} /></div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col items-start gap-1.5">
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 w-14 rounded-full bg-cream-soft"><span className="block h-1.5 rounded-full bg-rust" style={{ width: `${Math.min(100, c.score)}%` }} /></span>
                            <span className="font-semibold">{Math.round(c.score)}%</span>
                          </span>
                          <Badge status={c.match_tag} />
                          {hasMust && <MustHaves missed={c.mandatory_missed} />}
                        </div>
                      </td>
                      {requirements.map((r) => (
                        <td key={r.requirement_id} className="px-2 py-3 text-center"><Mark cell={c.breakdown[r.requirement_id]} /></td>
                      ))}
                      <td className="px-3 py-3 text-right">
                        <Link to={`/hr/inbox/${c.application_id}`} className="inline-flex h-8 items-center rounded-lg border border-line-strong px-3 text-xs font-medium hover:border-amber hover:bg-cream-soft">
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* ---------------- Not scored yet ---------------- */}
      {pending.length > 0 && (
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">Pending evaluation</h2>
            <Badge status="PENDING">{pending.length}</Badge>
          </div>
          <p className="text-sm text-muted">These applications will be ranked as soon as the AI Agent scores them.</p>
          <ul className="flex flex-wrap gap-2">
            {pending.map((c) => (
              <li key={c.application_id}>
                <Link to={`/hr/inbox/${c.application_id}`} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm hover:border-amber hover:bg-cream-soft">
                  {c.full_name} <span className="text-xs text-muted">Ref No. {c.application_id}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
