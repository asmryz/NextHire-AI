// backend/utils/answerRules.js
// Logical limits for the candidate application form. The SAME rules are in
// frontend/src/utils/answerRules.js (frontend), so nobody can skip them by calling the API directly.
// Works for forms that were already generated too: fields are recognised by field_key
// (standard questions) or by their label (requirement questions such as "Years of experience with React").
//
//   cleanInput(field, value)   -> blocks impossible typing (letters in a year, 3-digit experience ...)
//   ruleErrors(fields, answers) -> { [field_id]: 'message' } for answers that are not logical

const YEARS_BACK = 25;            // graduation / degree year: at most 25 years ago ...
const AHEAD = 4;                  // ... or up to 4 years ahead (expected, still studying)
const MAX_EXPERIENCE = 50;        // years
const WORK_BEFORE_GRAD = 4;       // years of work allowed before graduating (part-time, diploma)
const MAX_TEXT = 200;
const MAX_LONG = 2000;

const thisYear = () => new Date().getFullYear();
const minYear = () => thisYear() - YEARS_BACK;
const maxYear = () => thisYear() + AHEAD;

// Years for the graduation dropdown, newest first, e.g. ['2030', ..., '2001']
function yearOptions() {
  const out = [];
  for (let y = maxYear(); y >= minYear(); y -= 1) out.push(String(y));
  return out;
}
const str = (v) => (v === undefined || v === null ? '' : String(v));

// What kind of answer a field expects
function kindOf(f) {
  const key = f.field_key || '';
  const label = str(f.label).toLowerCase();
  if (key === 'full_name') return 'name';
  if (key === 'city') return 'place';
  if (key === 'degree_field' || key === 'institution') return 'education';
  if (key === 'current_title' || key === 'current_employer') return 'job';
  if (key === 'graduation_year') return 'year';
  if (key === 'total_experience') return 'totalExperience';
  if (key === 'key_skills') return 'skills';
  // HR may rename or add these questions, so the label decides too
  if ((f.field_type === 'NUMBER' || f.field_type === 'TEXT') && label.includes('year')
      && /graduat|passing|completion/.test(label)) return 'year';
  if (f.field_type === 'NUMBER') {
    if (label.includes('experience')) return 'experienceYears';
    return 'number';
  }
  if (f.field_type === 'TEXT' && /\byear\b/.test(label)) return label.includes('certif') ? 'textWithPastYear' : 'textWithYear';
  if (f.field_type === 'PHONE') return 'phone';
  if (f.field_type === 'DATE') return 'date';
  if (f.field_type === 'TEXTAREA') return 'long';
  if (f.field_type === 'TEXT') return 'text';
  return null;
}

// Keep only what can be valid while the candidate types
function cleanInput(field, value) {
  const v = str(value);
  switch (kindOf(field)) {
    case 'name':
    case 'place':
      return v.replace(/[^A-Za-z .'-]/g, '').replace(/\s{2,}/g, ' ').slice(0, 100);
    case 'year':
      return v.replace(/\D/g, '').slice(0, 4);
    case 'totalExperience':
    case 'experienceYears': {
      // up to 2 digits, optional .5 style decimal: "2", "2.5", "12"
      const m = v.replace(/[^\d.]/g, '').match(/^(\d{0,2})(\.\d?)?/);
      return m ? `${m[1]}${m[2] || ''}` : '';
    }
    case 'number': {
      const m = v.replace(/[^\d.]/g, '').match(/^(\d{0,6})(\.\d{0,2})?/);
      return m ? `${m[1]}${m[2] || ''}` : '';
    }
    case 'phone':
      return v.replace(/(?!^\+)[^\d]/g, '').slice(0, 13);
    case 'long':
      return v.slice(0, MAX_LONG);
    case 'text':
    case 'education':
    case 'job':
    case 'textWithYear':
    case 'textWithPastYear':
      return v.slice(0, MAX_TEXT);
    default:
      return v;
  }
}

const hasLetters = (v, n = 2) => (v.match(/[A-Za-z]/g) || []).length >= n;
const repeated = (v) => /(.)\1{5,}/.test(v.replace(/\s/g, '')); // "aaaaaaa", "1111111"

// One answer on its own. Returns a message or null.
function checkOne(f, raw) {
  const v = str(raw).trim();
  if (!v) return null; // "required" is checked separately
  const now = thisYear();
  const lo = minYear();
  const hi = maxYear();

  switch (kindOf(f)) {
    case 'name':
      if (!/^[A-Za-z][A-Za-z .'-]*$/.test(v) || !hasLetters(v, 3) || v.length > 100) return 'Use letters only (at least 3 letters).';
      return null;
    case 'place':
      if (!/^[A-Za-z][A-Za-z .'-]*$/.test(v) || !hasLetters(v, 2) || v.length > 60) return 'Enter a valid city name (letters only).';
      return null;
    case 'education':
      if (v.length < 2 || v.length > 150 || !hasLetters(v, 2)) return 'Enter a real name (2 to 150 characters, with letters).';
      if (!/^[A-Za-z0-9 &(),.'/-]+$/.test(v)) return 'Use letters, numbers and basic punctuation only.';
      if (repeated(v)) return 'Please enter a real answer.';
      return null;
    case 'job':
      if (v.length < 2 || v.length > 100 || !hasLetters(v, 2)) return 'Enter a real name (2 to 100 characters, with letters).';
      if (repeated(v)) return 'Please enter a real answer.';
      return null;
    case 'year': {
      if (!/^\d{4}$/.test(v)) return 'Enter a 4-digit year, e.g. 2024.';
      const y = Number(v);
      if (y < lo || y > hi) return `Choose a year between ${lo} and ${hi}.`;
      return null;
    }
    case 'totalExperience':
    case 'experienceYears': {
      if (/^\d+(\.\d+)?$/.test(v) && Number(v) > MAX_EXPERIENCE) return `Experience cannot be more than ${MAX_EXPERIENCE} years.`;
      if (!/^\d{1,2}(\.\d)?$/.test(v)) return 'Enter years as a number, e.g. 2 or 2.5.';
      return null;
    }
    case 'number':
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return 'Enter a valid number (0 or more).';
      return null;
    case 'textWithYear':
    case 'textWithPastYear': {
      const top = kindOf(f) === 'textWithPastYear' ? now : hi;
      const bad = (v.match(/\b(1[0-9]|2[0-9])\d{2}\b/g) || []).map(Number).find((y) => y < lo || y > top);
      if (bad) return `The year ${bad} is not possible. Use a year between ${lo} and ${top}.`;
      if (repeated(v)) return 'Please enter a real answer.';
      return null;
    }
    case 'skills': {
      const items = v.split(',').map((s) => s.trim()).filter(Boolean);
      if (items.length > 25) return 'Add at most 25 skills.';
      if (items.some((s) => s.length > 40)) return 'Each skill must be 40 characters or fewer.';
      if (items.some((s) => !/[A-Za-z]/.test(s))) return 'Each skill must contain letters, e.g. React, SQL.';
      return null;
    }
    case 'phone': {
      let d = v.replace(/[\s-]/g, '');
      if (d.startsWith('+92')) d = `0${d.slice(3)}`;
      else if (d.startsWith('92') && d.length === 12) d = `0${d.slice(2)}`;
      if (!/^03\d{9}$/.test(d)) return 'Enter an 11-digit mobile number starting with 03.';
      return null;
    }
    case 'date': {
      const d = new Date(`${v}T00:00:00`);
      if (Number.isNaN(d.getTime())) return 'Please enter a valid date.';
      const y = d.getFullYear();
      if (y < 1950 || y > now + 10) return `Enter a date between 1950 and ${now + 10}.`;
      return null;
    }
    case 'long':
      if (v.length > MAX_LONG) return `Answer must be ${MAX_LONG} characters or fewer.`;
      if (!hasLetters(v, 3) || repeated(v)) return 'Please describe it in words.';
      return null;
    case 'text':
      if (v.length > MAX_TEXT) return `Answer must be ${MAX_TEXT} characters or fewer.`;
      if (repeated(v)) return 'Please enter a real answer.';
      return null;
    default:
      return null;
  }
}

// All answers, including checks that compare two answers. answers = { [field_id]: value }
function ruleErrors(fields, answers) {
  const errors = {};
  const valueOf = (f) => str(answers[f.field_id] ?? answers[String(f.field_id)]).trim();

  fields.forEach((f) => {
    const msg = checkOne(f, valueOf(f));
    if (msg) errors[f.field_id] = msg;
  });

  // Cross checks
  const total = fields.find((f) => f.field_key === 'total_experience');
  const grad = fields.find((f) => f.field_key === 'graduation_year');
  const totalYears = total && !errors[total.field_id] && valueOf(total) !== '' ? Number(valueOf(total)) : null;
  const gradYear = grad && !errors[grad.field_id] && valueOf(grad) !== '' ? Number(valueOf(grad)) : null;

  // A skill or area cannot have more experience than the total
  if (totalYears !== null) {
    fields
      .filter((f) => kindOf(f) === 'experienceYears' && !errors[f.field_id] && valueOf(f) !== '')
      .forEach((f) => {
        if (Number(valueOf(f)) > totalYears) {
          errors[f.field_id] = `Cannot be more than your total work experience (${totalYears} years).`;
        }
      });
  }

  // Experience must make sense next to the graduation year
  if (totalYears !== null && gradYear !== null) {
    const possible = Math.max(0, thisYear() - gradYear) + WORK_BEFORE_GRAD;
    if (totalYears > possible) {
      errors[total.field_id] = `With graduation in ${gradYear}, total experience can be at most ${possible} years.`;
    }
  }
  return errors;
}

module.exports = { cleanInput, ruleErrors, kindOf, yearOptions };
