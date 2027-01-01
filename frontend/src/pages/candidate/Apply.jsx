// frontend/src/pages/candidate/Apply.jsx
// Owner: Shivani
// SRS 4.3: the position-specific structured form (no CV), optional portfolio link,
// validation, submit -> confirmation email. Personal details are pre-filled from the profile.
// Logical limits (years, experience, names, phone ...) come from utils/answerRules.js.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { getErrorMessage } from '../../services/api';
import { Alert, Button, Input, Spinner } from '../../components/ui';
import FormFieldInput, { groupBySection } from '../../components/FormFieldInput';
import LottiePlayer from '../../components/LottiePlayer';
import BackButton from '../../components/candidate/BackButton';
import successAnimation from '../../assets/success-check.json';
import { cleanInput, kindOf, ruleErrors } from '../../utils/answerRules';

const URL_RE = /^https?:\/\/[^\s.]+\.[^\s]{2,}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GENDER = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };
// Personal details and qualification come from the profile and are locked in the form
const LOCKED_KEYS = ['full_name', 'email', 'phone', 'cnic', 'gender', 'city', 'highest_qualification', 'graduation_year'];

// Answers taken from the candidate's profile (SRS: profile details pre-fill applications)
function prefill(fields, profile) {
  if (!profile) return {};
  const fromProfile = {
    full_name: profile.full_name,
    email: profile.email,
    phone: profile.phone,
    cnic: profile.cnic,
    city: profile.city,
    gender: GENDER[profile.gender],
    highest_qualification: profile.highest_qualification,
    graduation_year: profile.qualification_year,
  };
  const out = {};
  for (const f of fields) {
    const v = f.field_key ? fromProfile[f.field_key] : null;
    if (!v) continue;
    if (Array.isArray(f.options) && f.options.length && !f.options.includes(v)) continue; // must be a valid option
    out[f.field_id] = String(v);
  }
  return out;
}

export default function Apply() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [answers, setAnswers] = useState({});
  const [portfolio, setPortfolio] = useState('');
  const [errors, setErrors] = useState({});   // errors sent back by the server
  const [touched, setTouched] = useState({});  // fields the candidate has changed (errors show at once)
  const [submitted, setSubmitted] = useState(false);
  const [locked, setLocked] = useState({});    // field_id -> true when the value comes from the profile
  const [birthYear, setBirthYear] = useState(null); // from the profile, only to check what experience is possible
  const [message, setMessage] = useState('');
  const [badFields, setBadFields] = useState([]); // [{ id, label }] listed in the popup after Submit
  const [flashId, setFlashId] = useState(null);       // field briefly highlighted after a jump
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    Promise.all([api.get(`/candidate/vacancies/${id}`), api.get('/candidate/profile').catch(() => ({ data: {} }))])
      .then(([vac, prof]) => {
        setData(vac.data);
        const filled = prefill(vac.data.vacancy.form_fields, prof.data.profile);
        setBirthYear(Number(String(prof.data.profile?.date_of_birth || '').slice(0, 4)) || null);
        setAnswers(filled);
        setLocked(Object.fromEntries(vac.data.vacancy.form_fields
          .filter((f) => LOCKED_KEYS.includes(f.field_key) && filled[f.field_id])
          .map((f) => [f.field_id, true])));
      })
      .catch((err) => setMessage(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [id]);

  const setAnswer = (fieldId, value) => {
    const f = data?.vacancy.form_fields.find((x) => x.field_id === fieldId);
    // "No" to a qualification question: its degree / year box is not needed any more
    const related = f && f.requirement_id && f.field_type === 'RADIO' && value === 'No'
      ? data.vacancy.form_fields.filter((x) => x.requirement_id === f.requirement_id && kindOf(x) === 'degreeDetail')
      : [];
    setAnswers((a) => ({ ...a, [fieldId]: value, ...Object.fromEntries(related.map((x) => [x.field_id, ''])) }));
    setTouched((t) => ({ ...t, [fieldId]: true }));
    setErrors((e) => ({ ...e, [fieldId]: '' }));
  };

  // Every problem in the form right now (pure: used live while typing and on submit)
  const findErrors = (fields) => {
    const e = {};
    for (const f of fields) {
      const v = String(answers[f.field_id] ?? '').trim();
      if (!v) {
        if (f.is_required) e[f.field_id] = 'This field is required';
        continue;
      }
      if (f.field_type === 'NUMBER' && (!Number.isFinite(Number(v)) || Number(v) < 0)) e[f.field_id] = 'Please enter a valid number.';
      if (f.field_type === 'URL' && !URL_RE.test(v)) e[f.field_id] = 'Please enter a valid URL';
      if (f.field_type === 'EMAIL' && !EMAIL_RE.test(v)) e[f.field_id] = 'Please enter a valid email address.';
      if (f.field_key === 'cnic' && !/^\d{5}-\d{7}-\d$/.test(v)) e[f.field_id] = 'Please enter a valid CNIC (XXXXX-XXXXXXX-X).';
    }
    // Logical checks: year ranges, max experience, skill years <= total years, names, phone ...
    Object.entries(ruleErrors(fields, answers, { birthYear })).forEach(([fieldId, msg]) => {
      if (!e[fieldId]) e[fieldId] = msg;
    });
    if (portfolio.trim() && !URL_RE.test(portfolio.trim())) e.portfolio_link = 'Please enter a valid URL';
    return e;
  };

  const live = useMemo(() => (data ? findErrors(data.vacancy.form_fields) : {}), [data, answers, portfolio, birthYear]); // eslint-disable-line react-hooks/exhaustive-deps
  // Server errors first; otherwise a field shows its problem as soon as it is changed (or after Submit)
  const errorFor = (id) => errors[id] || ((submitted || touched[id]) ? live[id] : '') || '';

  // Scroll to a field, highlight it for a moment and put the cursor in it
  const goTo = (id) => {
    const el = document.getElementById(`field-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashId(null);
    requestAnimationFrame(() => setFlashId(id));
    setTimeout(() => el.querySelector('input:not([disabled]), textarea, select:not([disabled]), button:not([disabled])')?.focus({ preventScroll: true }), 450);
  };

  // Items still wrong; the list shrinks while the candidate fixes them
  const stillBad = badFields
    .map((b) => ({ ...b, error: b.id === 'portfolio' ? live.portfolio_link : errorFor(b.id) }))
    .filter((b) => b.error);

  const onSubmit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    const bad = data.vacancy.form_fields.filter((f) => live[f.field_id]).map((f) => ({ id: f.field_id, label: f.label }));
    if (live.portfolio_link) bad.push({ id: 'portfolio', label: 'Portfolio / context link' });
    setBadFields(bad);
    if (bad.length) {
      setMessage('Your application was not sent yet. Click an item to go straight to it.');
      requestAnimationFrame(() => document.getElementById('form-errors')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    setSubmitting(true);
    setMessage('');
    try {
      const { data: res } = await api.post(`/candidate/vacancies/${id}/apply`, { answers, portfolio_link: portfolio.trim() });
      setDone(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const apiErrors = err.response?.data?.errors || {};
      setErrors({ ...(apiErrors.answers || {}), ...(apiErrors.portfolio_link ? { portfolio_link: apiErrors.portfolio_link } : {}) });
      setBadFields(data.vacancy.form_fields.filter((f) => apiErrors.answers?.[f.field_id]).map((f) => ({ id: f.field_id, label: f.label })));
      setMessage(getErrorMessage(err)); // keeps the form data on screen (SRS exception flow)
      requestAnimationFrame(() => document.getElementById('form-errors')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="flex justify-center py-20 text-rust"><Spinner label="Loading form" /></div>;

  if (!data) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10 sm:px-10">
        <Alert type="error">{message || 'Vacancy not found.'}</Alert>
        <Link to="/candidate/vacancies" className="font-semibold underline">Back to open positions</Link>
      </div>
    );
  }

  const { vacancy: v, can_apply: canApply, reason } = data;

  // ---------- success screen
  if (done) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-4 py-16 text-center sm:px-10">
        <LottiePlayer data={successAnimation} loop={false} className="w-40" />
        <h1 className="text-3xl font-semibold tracking-tight">Application submitted</h1>
        <p className="text-sm text-muted">
          {done.message} You applied for <span className="font-medium text-brown">{v.title}</span>.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={() => navigate(`/candidate/applications/${done.application_id}`)}>View my application</Button>
          <Button variant="secondary" onClick={() => navigate('/candidate')}>Go to dashboard</Button>
        </div>
      </div>
    );
  }

  const groups = groupBySection(v.form_fields);
  const filled = (f) => String(answers[f.field_id] ?? '').trim() !== '';
  const required = v.form_fields.filter((f) => f.is_required);
  const progress = required.length ? Math.round((required.filter(filled).length / required.length) * 100) : 100;
  const WIDE = ['TEXTAREA', 'LIST', 'RADIO'];
  const completedYearId = v.form_fields.find((f) => f.field_key === 'graduation_year')?.field_id;
  const qualFieldId = v.form_fields.find((f) => f.field_key === 'highest_qualification')?.field_id;
  const cityFieldId = v.form_fields.find((f) => f.field_key === 'city')?.field_id;
  // the Yes / No / Currently studying answer that a degree box belongs to
  const mainAnswerFor = (f) => {
    if (kindOf(f) !== 'degreeDetail' || !f.requirement_id) return '';
    const main = v.form_fields.find((m) => m.requirement_id === f.requirement_id && m.field_type === 'RADIO');
    return main ? answers[main.field_id] || '' : 'Yes';
  };

  return (
    <div className="flex flex-col">
      <section className="bg-cream">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 sm:px-8">
          <BackButton to={`/candidate/vacancies/${v.vacancy_id}`}>Back to vacancy</BackButton>
          <div>
            <p><span className="inline-flex rounded-full bg-amber px-3 py-1 text-sm font-bold text-brown">{v.department}</span></p>
            <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Apply for {v.title}</h1>
            <p className="mt-2 text-sm italic text-muted">Fields marked * are required. No CV upload is needed.</p>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-8">
        {!canApply ? (
          <div className="flex max-w-3xl flex-col gap-4">
            <Alert type="info">{reason}</Alert>
            <div className="flex flex-wrap gap-3">
              {data.profile && data.profile.completeness < 100 && (
                <Button onClick={() => navigate('/candidate/profile')}>Complete my profile</Button>
              )}
              <Button variant="secondary" onClick={() => navigate('/candidate/vacancies')}>Browse other positions</Button>
            </div>
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            {/* ---------------- The form ---------------- */}
            <form id="apply-form" onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-5">
              {/* What is still wrong, at the top of the form; shrinks while the candidate fixes it */}
              {message && (submitted ? (stillBad.length > 0 || badFields.length === 0) : true) && (
                <div id="form-errors" role="alert" className="scroll-mt-28 animate-fade-up overflow-hidden rounded-2xl border border-danger/25 bg-white">
                  <div className="flex items-start gap-3 border-l-4 border-danger bg-danger-soft/60 px-4 py-3.5">
                    <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-danger" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5M12 16h.01" />
                    </svg>
                    <div className="min-w-0">
                      <p className="font-semibold text-danger">
                        {stillBad.length ? `${stillBad.length} ${stillBad.length === 1 ? 'answer needs' : 'answers need'} fixing` : 'Could not submit'}
                      </p>
                      <p className="text-sm text-muted">{message}</p>
                    </div>
                  </div>
                  {stillBad.length > 0 && (
                    <ul className="divide-y divide-line">
                      {stillBad.map((b) => (
                        <li key={b.id}>
                          <button type="button" onClick={() => goTo(b.id)}
                            className="group flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-cream-soft">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
                            <span className="min-w-0 flex-1">
                              <span className="font-medium text-brown">{b.label}</span>
                              <span className="text-danger"> · {b.error}</span>
                            </span>
                            <span className="shrink-0 text-xs font-semibold text-rust opacity-70 group-hover:opacity-100">Go to field →</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {groups.map((g, gi) => (
                <section key={`${g.section}-${gi}`} id={`sec-${gi}`} className="scroll-mt-24 rounded-2xl border border-line bg-white p-5 sm:p-6">
                  <h2 className="flex items-center gap-2.5 text-lg font-semibold">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-cream text-xs text-rust">{gi + 1}</span>
                    {g.label}
                  </h2>
                  <div className="mt-5 grid gap-x-5 gap-y-4 md:grid-cols-2">
                    {g.fields.map((f) => (
                      <div key={f.field_id} id={`field-${f.field_id}`} className={`-m-2 scroll-mt-28 rounded-xl p-2 ${flashId === f.field_id ? 'animate-flash' : ''} ${WIDE.includes(f.field_type) || kindOf(f) === 'degreeDetail' ? 'md:col-span-2' : ''}`}>
                        <FormFieldInput
                          field={f}
                          value={answers[f.field_id] || ''}
                          onChange={(val) => setAnswer(f.field_id, cleanInput(f, val))}
                          error={errorFor(f.field_id)}
                          locked={Boolean(locked[f.field_id])}
                          mainAnswer={mainAnswerFor(f)}
                          completedYear={Number(answers[completedYearId]) || null}
                          qualification={answers[qualFieldId] || ''}
                          city={answers[cityFieldId] || ''}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              ))}

              <section id="field-portfolio" className={`scroll-mt-28 ${flashId === 'portfolio' ? 'animate-flash' : ''}`}><div className="rounded-2xl border border-line bg-white p-5 sm:p-6">
                <Input
                  label="Portfolio / context link (optional)"
                  type="url"
                  placeholder="https://github.com/your-name"
                  hint="Your GitHub, LinkedIn or personal website."
                  value={portfolio}
                  onChange={(e) => { setPortfolio(e.target.value); setTouched((t) => ({ ...t, portfolio: true })); setErrors((x) => ({ ...x, portfolio_link: '' })); }}
                  error={errors.portfolio_link || ((submitted || touched.portfolio) ? live.portfolio_link : '')}
                />
              </div></section>

              {/* Submit for phones/tablets (on laptops the side panel has it) */}
              <div className="flex flex-col gap-2 lg:hidden">
                <Button type="submit" loading={submitting} fullWidth>Submit application</Button>
                <span className="text-center text-xs italic text-muted">You can apply to this vacancy only once.</span>
              </div>
            </form>

            {/* ---------------- Side panel (stays in view) ---------------- */}
            <aside className="hidden rounded-2xl border border-line bg-white p-5 lg:sticky lg:top-24 lg:flex lg:flex-col lg:gap-5">
              <div>
                <p className="text-xs text-muted">Applying for</p>
                <p className="mt-0.5 font-semibold leading-snug">{v.title}</p>
                <p className="text-xs font-semibold text-brown">{v.department}</p>
              </div>
              <div>
                <div className="flex justify-between text-sm">
                  <span className="font-medium">Required answers</span>
                  <span className="text-muted">{progress}%</span>
                </div>
                <div className="mt-2 h-2 rounded-full bg-cream-soft" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Form completed">
                  <div className="h-2 rounded-full bg-rust transition-[width] duration-500" style={{ width: `${progress}%` }} />
                </div>
              </div>
              <nav aria-label="Form sections">
                <ul className="flex flex-col gap-1">
                  {groups.map((g, gi) => {
                    const req = g.fields.filter((f) => f.is_required);
                    const done = req.length > 0 && req.every(filled);
                    return (
                      <li key={`${g.section}-${gi}`}>
                        <a href={`#sec-${gi}`} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-cream-soft active:bg-brown active:text-cream">
                          <span>{g.label}</span>
                          <span className={`text-xs ${done ? 'text-success' : 'text-muted'}`}>{req.length === 0 ? 'Optional' : done ? '✓ Done' : `${req.filter(filled).length}/${req.length}`}</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </nav>
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <Button type="submit" form="apply-form" loading={submitting} fullWidth>Submit application</Button>
                <span className="text-center text-xs italic text-muted">You can apply to this vacancy only once.</span>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
