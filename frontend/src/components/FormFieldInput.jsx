
// Draws one application-form question in the right control for its type.
//   <FormFieldInput field={f} value={v} onChange={(val) => ...} error={...} />
//   qualification: the chosen highest qualification (decides which graduation years are offered)
//   locked: taken from the candidate's profile, shown but not editable here
import { Input, RadioGroup, SearchSelect, Select, Textarea } from './ui';
import { kindOf, yearOptions } from '../utils/answerRules';
import { CITIES, UNIVERSITIES, DEGREES, institutesFor } from '../utils/pakistan';

const LOCKED_HINT = 'From your profile. To change it, edit My profile.';

export const SECTION_LABELS = {
  PERSONAL: 'Personal details',
  EDUCATION: 'Education',
  EXPERIENCE: 'Work experience',
  SKILLS: 'Skills',
  ROLE: 'Role requirements',
  CLOSING: 'Anything else',
};
export const SECTION_ORDER = ['PERSONAL', 'EDUCATION', 'EXPERIENCE', 'SKILLS', 'ROLE', 'CLOSING'];

// [{ section, label, fields: [...] }] keeping the form's own order
export function groupBySection(fields) {
  const groups = [];
  for (const f of fields) {
    const key = f.section || 'ROLE';
    let g = groups[groups.length - 1];
    if (!g || g.section !== key) {
      g = { section: key, label: SECTION_LABELS[key] || key, fields: [] };
      groups.push(g);
    }
    g.fields.push(f);
  }
  return groups;
}

// NUMBER is a text box with a number keypad: a type="number" input can show digits the form never saved
const INPUT_TYPE = { TEXT: 'text', NUMBER: 'text', DATE: 'date', LIST: 'text', URL: 'url', EMAIL: 'email', PHONE: 'tel' };

// Types CNIC as XXXXX-XXXXXXX-X
const formatCnic = (value) => {
  const d = String(value).replace(/\D/g, '').slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
};

// "Degree name, institute and year": three parts saved as one answer "Degree | Institute | Year"
function DegreeDetailInput({ label, value, onChange, error, hint, mainAnswer, completedYear, disabled }) {
  const parts = String(value || '').split(' | ');
  const [degree, institute, year] = parts.length === 3 ? parts : [value || '', '', ''];
  const save = (d, i, y) => onChange?.(d || i || y ? `${d.replace(/\|/g, '')} | ${i} | ${y}` : '');
  const now = new Date().getFullYear();

  if (!mainAnswer || mainAnswer === 'No') {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-[length:var(--label-size,13px)] font-medium text-brown">{label}</p>
        <p className="text-sm italic text-muted">{mainAnswer === 'No' ? 'Not needed, because you answered "No".' : 'Answer the question above first.'}</p>
        {error && <p className="text-[length:var(--label-size,13px)] text-danger">{error}</p>}
      </div>
    );
  }
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-1.5 text-[length:var(--label-size,13px)] font-medium text-brown">{label}</legend>
      <div className="grid gap-3 md:grid-cols-3">
        <SearchSelect label="Degree name" options={DEGREES} placeholder="Search degree" value={degree}
          onChange={(d) => save(d, institute, year)} />
        <SearchSelect label="Institute" options={UNIVERSITIES} placeholder="Search institute" value={institute}
          onChange={(i) => save(degree, i, year)} />
        <Select label={mainAnswer === 'Currently studying' ? 'Expected year' : 'Year completed'} placeholder="Select a year" value={year}
          onChange={(e) => save(degree, institute, e.target.value)}
          options={yearOptions(mainAnswer, completedYear).map((y) => ({ value: y, label: Number(y) > now ? `${y} (expected)` : y }))} />
      </div>
      {error ? <p className="text-[length:var(--label-size,13px)] text-danger">{error}</p>
        : hint ? <p className="text-[length:var(--label-size,13px)] text-muted">{hint}</p> : null}
    </fieldset>
  );
}

// Institutes for the qualification, the candidate's own city first
function instituteOptions(qualification, city) {
  const list = institutesFor(qualification);
  if (!city) return list;
  const mine = list.filter((x) => x.endsWith(`, ${city}`));
  return [...mine, ...list.filter((x) => !x.endsWith(`, ${city}`))];
}
const SCHOOL_LEVEL = ['Matric / O-Level', 'Intermediate / A-Level'];

export default function FormFieldInput({ field: f, value = '', onChange, error, disabled = false, readOnly = false, locked = false, mainAnswer = '', completedYear = null, qualification = '', city = '' }) {
  const label = f.label || 'Untitled question';
  const kind = kindOf(f);
  const lockedNow = locked || readOnly;
  // Old forms may still carry help text meant for HR; the candidate does not need it
  const ownHint = f.help_text && !/scoring/i.test(f.help_text) ? f.help_text : undefined;
  const hint = locked ? LOCKED_HINT : ownHint || (f.field_type === 'LIST' ? 'Separate items with commas.' : undefined);
  // A locked choice shows only the chosen option, so it cannot look changeable
  const options = Array.isArray(f.options) ? (locked && value ? f.options.filter((o) => o === value) : f.options) : [];

  if (f.field_type === 'RADIO') {
    return (
      <RadioGroup label={label} options={options} value={value} onChange={onChange} error={error} hint={hint} required={f.is_required} disabled={disabled || lockedNow} />
    );
  }
  if (kind === 'degreeDetail') {
    return (
      <DegreeDetailInput label={label} value={value} onChange={onChange} error={error} hint={hint}
        mainAnswer={mainAnswer} completedYear={completedYear} disabled={disabled || lockedNow} />
    );
  }
  if (kind === 'city' || kind === 'institute') {
    return (
      <SearchSelect
        label={label}
        value={value}
        onChange={onChange}
        options={kind === 'city' ? CITIES : instituteOptions(qualification, city)}
        placeholder={kind === 'city' ? 'Search your city'
          : SCHOOL_LEVEL.includes(qualification) ? 'Search your school or college' : 'Search your university or institute'}
        error={error}
        hint={hint}
        required={f.is_required}
        disabled={disabled || lockedNow}
      />
    );
  }
  if (f.field_type === 'SELECT') {
    return (
      <Select
        label={label}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder="Select an option"
        options={options.map((o) => ({ value: o, label: o }))}
        error={error}
        hint={hint}
        required={f.is_required}
        disabled={disabled || lockedNow}
      />
    );
  }
  if (kind === 'year') {
    const now = new Date().getFullYear();
    return (
      <Select
        label={label}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder="Select a year"
        hint={hint}
        options={(locked && value ? [String(value)] : yearOptions()).map((y) => ({ value: y, label: Number(y) > now ? `${y} (expected)` : y }))}
        error={error}
        required={f.is_required}
        disabled={disabled || lockedNow}
      />
    );
  }
  if (f.field_type === 'TEXTAREA') {
    return (
      <Textarea label={label} rows={3} maxLength={2000} value={value} onChange={(e) => onChange?.(e.target.value)} error={error} hint={hint} required={f.is_required} disabled={disabled} readOnly={readOnly} />
    );
  }
  const isCnic = f.field_key === 'cnic';
  return (
    <Input
      label={label}
      type={INPUT_TYPE[f.field_type] || 'text'}
      inputMode={isCnic ? 'numeric' : f.field_type === 'NUMBER' ? 'decimal' : undefined}
      placeholder={isCnic ? 'XXXXX-XXXXXXX-X' : f.field_type === 'URL' ? 'https://' : undefined}
      value={value}
      onChange={(e) => onChange?.(isCnic ? formatCnic(e.target.value) : e.target.value)}
      error={error}
      hint={hint}
      required={f.is_required}
      disabled={disabled}
      readOnly={lockedNow}
    />
  );
}
