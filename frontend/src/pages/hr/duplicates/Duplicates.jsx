// frontend/src/pages/hr/duplicates/Duplicates.jsx
// Owner: Shivani
// SRS 4.6 Flagged Duplicates (HR Admin):
//   REQ-37 list of flagged applications        GET  /api/duplicates?status=
//   REQ-38 side by side, matching fields marked GET  /api/duplicates/:id
//   REQ-39 Merge / Discard / Dismiss + log     POST /api/duplicates/:id/resolve
// Routes: /hr/duplicates and /hr/duplicates/:flagId
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { getErrorMessage } from '../../../services/api';
import { Alert, Avatar, Badge, Button, Card, ConfirmDialog, PageHeader, Spinner } from '../../../components/ui';

const TABS = [
  { value: 'OPEN', label: 'Open' },
  { value: 'MERGED', label: 'Merged' },
  { value: 'DISCARDED', label: 'Discarded' },
  { value: 'DISMISSED', label: 'Dismissed' },
];
const RESOLVED = { MERGED: 'Merged', DISCARDED: 'Discarded', DISMISSED: 'Dismissed (not a duplicate)' };
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// One application in the comparison header
function SideHeader({ side, label, keep, onKeep, canChoose }) {
  return (
    <div className={`flex min-w-0 flex-col gap-2 rounded-xl border-[1.5px] p-3 ${keep ? 'border-success bg-success-soft/40' : 'border-line bg-white'}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">{label}</p>
      <div className="flex items-center gap-3">
        <Avatar name={side.full_name} src={side.profile_picture_url} size={40} />
        <div className="min-w-0">
          <Link to={`/hr/inbox/${side.application_id}`} className="block truncate font-semibold hover:text-rust">{side.full_name}</Link>
          <p className="text-xs text-muted">Ref No. {side.application_id} · {fmt(side.submitted_at)}</p>
        </div>
      </div>
      <p className="truncate text-sm">{side.vacancy_title}</p>
      <div className="flex flex-wrap gap-1.5">
        {side.score != null ? (
          <>
            <Badge tone="neutral">{Math.round(side.score)}%</Badge>
            {side.match_tag && <Badge status={side.match_tag} />}
          </>
        ) : <Badge status="PENDING" />}
        {!side.is_active && <Badge tone="danger">Inactive</Badge>}
      </div>
      {canChoose && (
        <label className="mt-1 flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="radio" name="keep" checked={keep} onChange={onKeep} className="h-4 w-4 accent-brown" />
          Keep this application
        </label>
      )}
    </div>
  );
}

function Compare({ flagId, onResolved }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [keepId, setKeepId] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'MERGE' | 'DISCARD' | 'DISMISS'
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setData(null);
    setError('');
    api
      .get(`/duplicates/${flagId}`)
      .then(({ data: d }) => {
        setData(d);
        // Default: keep the earlier application
        const older = new Date(d.left.submitted_at) <= new Date(d.right.submitted_at) ? d.left : d.right;
        setKeepId(older.application_id);
      })
      .catch((err) => setError(getErrorMessage(err)));
  }, [flagId]);

  const resolve = async () => {
    setBusy(true);
    try {
      const { data: res } = await api.post(`/duplicates/${flagId}/resolve`, { action: confirm, keep_application_id: keepId });
      setConfirm(null);
      onResolved(res.message);
    } catch (err) {
      setError(getErrorMessage(err));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert type="error">{error}</Alert>;
  if (!data) return <div className="flex justify-center py-16 text-rust"><Spinner label="Loading comparison" /></div>;

  const { flag, left, right, rows, same_vacancy: sameVacancy } = data;
  const open = flag.status === 'OPEN';
  const dropId = keepId === left.application_id ? right.application_id : left.application_id;
  const matches = rows.filter((r) => r.match).length;
  const confirmText = {
    MERGE: `Keep Ref No. ${keepId} and make Ref No. ${dropId} inactive? Its referral (if any) moves to the kept application.`,
    DISCARD: `Make Ref No. ${dropId} inactive and keep Ref No. ${keepId}?`,
    DISMISS: 'Mark these as different people? Both applications stay active.',
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Possible duplicate</h2>
          {open ? <Badge tone="danger">Open</Badge> : <Badge tone="neutral">{RESOLVED[flag.status]}</Badge>}
        </div>
        <p className="text-sm">
          <span className="font-medium">Why flagged:</span> {flag.match_reason}
          {flag.similarity != null && sameVacancy ? <span className="text-muted"> · answer similarity {Math.round(flag.similarity)}%</span> : null}
        </p>
        {!open && (
          <p className="text-sm text-muted">Resolved by {flag.resolved_by_name || 'HR'} on {fmt(flag.resolved_at)}.</p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <SideHeader side={left} label="Application A" keep={open && keepId === left.application_id} onKeep={() => setKeepId(left.application_id)} canChoose={open} />
          <SideHeader side={right} label="Application B" keep={open && keepId === right.application_id} onKeep={() => setKeepId(right.application_id)} canChoose={open} />
        </div>
      </Card>

      {/* Side by side (REQ-38): matching values highlighted */}
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="font-semibold">Side by side</h3>
          <p className="text-sm text-muted"><span className="mr-1 inline-block h-3 w-3 rounded-sm bg-amber/40 align-middle" aria-hidden="true" /> {matches} matching field{matches === 1 ? '' : 's'}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="bg-paper text-left text-xs uppercase tracking-[0.06em] text-muted">
                <th scope="col" className="w-[28%] px-3 py-2.5 font-medium">Field</th>
                <th scope="col" className="px-3 py-2.5 font-medium">A · Ref No. {left.application_id}</th>
                <th scope="col" className="px-3 py-2.5 font-medium">B · Ref No. {right.application_id}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const cell = `px-3 py-2.5 align-top break-words ${r.match ? 'bg-amber/25 font-semibold' : ''}`;
                return (
                  <tr key={i} className="border-t border-line">
                    <th scope="row" className="px-3 py-2.5 text-left align-top font-normal text-muted">
                      {r.label}
                      {r.match && <span className="sr-only"> (match)</span>}
                    </th>
                    <td className={cell}>{r.left || <span className="font-normal italic text-muted">—</span>}</td>
                    <td className={cell}>{r.right || <span className="font-normal italic text-muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!sameVacancy && (
          <p className="border-t border-line px-4 py-3 text-sm italic text-muted">
            Different vacancies, so only identity fields are compared.
          </p>
        )}
      </div>

      {/* Decision (REQ-39) */}
      {open && (
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="font-semibold">Decision</h3>
          <ul className="flex flex-col gap-1 text-sm text-muted">
            <li><span className="font-medium text-brown">Merge:</span> same person. Keep the selected application, the other becomes inactive and its referral moves over.</li>
            <li><span className="font-medium text-brown">Discard:</span> same person. The other application becomes inactive.</li>
            <li><span className="font-medium text-brown">Dismiss:</span> different people. Both stay active.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="important" onClick={() => setConfirm('MERGE')}>Merge</Button>
            <Button variant="danger" onClick={() => setConfirm('DISCARD')}>Discard</Button>
            <Button variant="secondary" onClick={() => setConfirm('DISMISS')}>Dismiss</Button>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === 'MERGE' ? 'Merge applications' : confirm === 'DISCARD' ? 'Discard duplicate' : 'Dismiss flag'}
        message={confirm ? confirmText[confirm] : ''}
        confirmText={confirm === 'MERGE' ? 'Merge' : confirm === 'DISCARD' ? 'Discard' : 'Dismiss'}
        cancelText="Cancel"
        danger={confirm === 'DISCARD'}
        loading={busy}
        onConfirm={resolve}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}

export default function Duplicates() {
  const { flagId } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('OPEN');
  const [data, setData] = useState({ flags: [], counts: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [scanning, setScanning] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    return api
      .get('/duplicates', { params: { status } })
      .then(({ data: d }) => setData(d))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [status]);

  useEffect(() => { load(); }, [load]);

  const scan = async () => {
    setScanning(true);
    setNotice('');
    try {
      const { data: res } = await api.post('/duplicates/scan');
      setNotice(res.message);
      await load();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1280px] flex-col gap-5">
      <PageHeader
        title="Flagged duplicates"
        subtitle="Applications that look like the same person (same CNIC, email or phone, or the same name with very similar answers)."
        actions={<Button variant="secondary" onClick={scan} loading={scanning}>Re-check now</Button>}
      />

      <Alert type="success">{notice}</Alert>
      <Alert type="error">{error}</Alert>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        {/* ---------------- List ---------------- */}
        <div className={`flex min-w-0 flex-col gap-3 ${flagId ? 'hidden lg:flex' : ''}`}>
          <div role="tablist" aria-label="Flag status" className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-white p-1">
            {TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={status === t.value}
                onClick={() => setStatus(t.value)}
                className={`min-h-9 rounded-lg px-1 text-xs font-semibold transition-colors ${
                  status === t.value ? 'bg-brown text-cream' : 'text-brown hover:bg-cream-soft'
                }`}
              >
                {t.label}{data.counts[t.value] ? ` (${data.counts[t.value]})` : ''}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-line bg-white">
            {loading ? (
              <div className="flex justify-center py-10 text-rust"><Spinner label="Loading flags" /></div>
            ) : data.flags.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted">
                {status === 'OPEN' ? 'No open duplicate flags. New applications are checked automatically.' : 'Nothing here yet.'}
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {data.flags.map((f) => (
                  <li key={f.flag_id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/hr/duplicates/${f.flag_id}`)}
                      aria-current={String(f.flag_id) === flagId ? 'true' : undefined}
                      className={`flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-paper ${String(f.flag_id) === flagId ? 'bg-cream-soft' : ''}`}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <span className="truncate">{f.a_name}</span>
                        <span className="text-muted" aria-hidden="true">↔</span>
                        <span className="truncate">{f.b_name}</span>
                      </span>
                      <span className="text-xs text-muted">Ref No. {f.a_id} & {f.b_id} · {f.a_vacancy === f.b_vacancy ? f.a_vacancy : 'different vacancies'}</span>
                      <span className="text-xs font-medium text-danger">{f.match_reason}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ---------------- Comparison ---------------- */}
        <div className="min-w-0">
          {flagId ? (
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => navigate('/hr/duplicates')}
                className="inline-flex h-9 w-fit items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-sm font-medium text-brown hover:border-amber hover:bg-cream-soft lg:hidden"
              >
                ← All flags
              </button>
              <Compare
                key={flagId}
                flagId={flagId}
                onResolved={async (message) => {
                  setNotice(message);
                  navigate('/hr/duplicates');
                  await load();
                }}
              />
            </div>
          ) : (
            <Card className="hidden flex-col items-center gap-2 px-6 py-16 text-center lg:flex">
              <p className="font-semibold">Select a flag</p>
              <p className="max-w-sm text-sm text-muted">Choose a flagged pair on the left to compare the two applications side by side and decide.</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
