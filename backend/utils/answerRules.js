// backend/utils/answerRules.js
// Logical limits for the candidate application form. The SAME rules are in
// frontend/src/utils/answerRules.js (frontend), so nobody can skip them by calling the API directly.
// Works for forms that were already generated too: fields are recognised by field_key
// (standard questions) or by their label (requirement questions such as "Years of experience with React").
//
//   cleanInput(field, value)   -> blocks impossible typing (letters in a year, 3-digit experience ...)
//   ruleErrors(fields, answers) -> { [field_id]: 'message' } for answers that are not logical

const { CITIES, UNIVERSITIES, DEGREES, SCHOOLS_AND_COLLEGES, TECHNICAL_INSTITUTES, institutesFor } = require('./pakistan');
const ALL_INSTITUTES = [...UNIVERSITIES, ...SCHOOLS_AND_COLLEGES, ...TECHNICAL_INSTITUTES];

const YEARS_BACK = 45;            // year a qualification was completed: up to 45 years ago (matches max experience) ...
const AHEAD = 5;                  // ... expected year while still studying: up to 5 years ahead
const MAX_EXPERIENCE = 45;        // years
const WORK_BEFORE_GRAD = 4;       // years of work allowed before graduating (part-time, diploma)
const MAX_TEXT = 200;
const MAX_LONG = 2000;

// Age based limits (date of birth and qualification year come from the profile):
const AGE_MIN = 16;               // youngest applicant
const AGE_MAX = 70;
const WORK_FROM_AGE = 16;         // work experience can start at 16 (part-time, first job)
const SKILL_FROM_AGE = 10;        // using a software / skill can start at 10 (school, hobby)
// Earliest age at which each qualification can be completed
const MIN_AGE_FOR = {
  'Matric / O-Level': 14,
  'Intermediate / A-Level': 16,
  Diploma: 17,
  "Bachelor's": 19,
  "Master's": 21,
  'MPhil / PhD': 23,
};

const thisYear = () => new Date().getFullYear();
const minYear = () => thisYear() - YEARS_BACK;
const maxYear = () => thisYear() + AHEAD;

// Highest qualification: these levels mean the candidate is still studying for a degree
const STILL_STUDYING = ['Matric / O-Level', 'Intermediate / A-Level'];
const DEGREE_DONE = ["Bachelor's", "Master's", 'MPhil / PhD'];

// The "graduation_year" question is the year the HIGHEST qualification was completed, so it is
// always this year or earlier (Intermediate passed in 2021 -> 2021). A degree still in progress is
// answered in the requirement question ("Currently studying" + expected year).
// Total work experience is counted from that year (+ a few years of part-time work before it).
function yearRange() {
  return [minYear(), thisYear()];
}
// Year choices for a degree in a requirement question: done -> past years, studying -> next 5 years
function degreeYearRange(answer, completedYear) {
  const now = thisYear();
  if (answer === 'Currently studying') return [now, now + AHEAD];
  return [minYear(), completedYear && completedYear <= now ? completedYear : now];
}
// Most years of experience possible for someone born in birthYear
function limitsFor(birthYear) {
  const age = birthYear ? thisYear() - birthYear : null;
  if (age === null) return { age: null, maxWork: MAX_EXPERIENCE, maxSkill: MAX_EXPERIENCE };
  const clamp = (n) => Math.max(0, Math.min(MAX_EXPERIENCE, n));
  return { age, maxWork: clamp(age - WORK_FROM_AGE), maxSkill: clamp(age - SKILL_FROM_AGE) };
}
// Years in which the highest qualification can have been completed
function qualificationYearRange(birthYear, qualification) {
  const lo = birthYear ? birthYear + (MIN_AGE_FOR[qualification] || 14) : minYear();
  return [Math.max(lo, minYear()), thisYear()];
}

function yearOptions(answer, completedYear) {
  const [lo, hi] = answer === undefined ? yearRange() : degreeYearRange(answer, completedYear);
  const out = [];
  for (let y = hi; y >= lo; y -= 1) out.push(String(y));
  return out;
}
const str = (v) => (v === undefined || v === null ? '' : String(v));
const inList = (list, v) => list.some((x) => x.toLowerCase() === str(v).trim().toLowerCase());

// What kind of answer a field expects
function kindOf(f) {
  const key = f.field_key || '';
  const label = str(f.label).toLowerCase();
  if (key === 'full_name') return 'name';
  if (key === 'city') return 'city';
  if (key === 'institution') return 'institute';
  if (key === 'degree_field') return 'education';
  if (key === 'current_title') return 'jobTitle';
  if (key === 'current_employer') return 'job';
  if (key === 'graduation_year') return 'year';
  if (/^degree name, institute and year/.test(label)) return 'degreeDetail';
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
  if (f.field_type === 'TEXTAREA') return /^describe/.test(label) ? 'description' : 'long';
  if (f.field_type === 'TEXT') return 'text';
  return null;
}

// Keep only what can be valid while the candidate types
function cleanInput(field, value) {
  const v = str(value);
  switch (kindOf(field)) {
    case 'name':
    case 'city':
      return v.replace(/[^A-Za-z .'-]/g, '').replace(/\s{2,}/g, ' ').slice(0, 100);
    case 'jobTitle':
      return v.replace(/[^A-Za-z .&()/'-]/g, '').replace(/\s{2,}/g, ' ').slice(0, 100);
    case 'year':
      return v.replace(/\D/g, '').slice(0, 4);
    case 'totalExperience':
    case 'experienceYears': {
      // up to 2 digits, optional .5 style decimal: "2", "2.5", "12"; "45+" for more than 45 years
      const plus = /\+\s*$/.test(v);
      const m = v.replace(/[^\d.]/g, '').match(/^(\d{0,2})(\.\d?)?/);
      const num = m ? `${m[1]}${m[2] || ''}` : '';
      return plus && num === String(MAX_EXPERIENCE) ? `${num}+` : num;
    }
    case 'number': {
      const m = v.replace(/[^\d.]/g, '').match(/^(\d{0,6})(\.\d{0,2})?/);
      return m ? `${m[1]}${m[2] || ''}` : '';
    }
    case 'phone':
      return v.replace(/(?!^\+)[^\d]/g, '').slice(0, 13);
    case 'long':
      return v.slice(0, MAX_LONG);
    case 'description':
      return v.replace(/\d/g, '').slice(0, MAX_LONG);
    case 'text':
    case 'education':
    case 'institute':
    case 'job':
    case 'textWithYear':
    case 'textWithPastYear':
      return v.slice(0, MAX_TEXT);
    default:
      return v;
  }
}

const hasLetters = (v, n = 2) => (v.match(/[A-Za-z]/g) || []).length >= n;
// Keyboard mashing, word by word. Short capital-letter words (HTML, HTTPS, BSCS) are acronyms and allowed.
//   no vowel in a long word ("fcvgbh"), 6+ consonants in a row ("csyhujhbjnk"),
//   or letters mixed with many digits ("v765676vbh", "g56789")
const mashedWord = (w) => {
  if (/^[A-Z]{2,6}\d{0,2}$/.test(w)) return false;
  if (/[A-Za-z]\d{3,}|\d{3,}[A-Za-z]/.test(w)) return true;
  const letters = w.replace(/[^A-Za-z]/g, '');
  if (letters.length < 5) return false;
  const vowels = (letters.match(/[aeiouy]/gi) || []).length;
  return vowels === 0 || /[b-df-hj-np-tv-xz]{6,}/i.test(letters);
};
const gibberish = (v) => str(v).split(/[\s,|/&().:;!?'"-]+/).some(mashedWord);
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
    case 'city':
      if (!inList(CITIES, v)) return 'Choose your city from the list (change it in My profile).';
      return null;
    case 'institute':
      if (!inList(ALL_INSTITUTES, v)) return 'Choose your school, college or university from the list.';
      return null;
    case 'jobTitle':
      if (!/^[A-Za-z][A-Za-z .&()/'-]*$/.test(v)) return 'Use letters only, e.g. Web Developer.';
      if (!hasLetters(v, 2) || v.length > 100) return 'Enter a real job title (2 to 100 letters).';
      if (repeated(v) || gibberish(v)) return 'Please enter a real job title, e.g. Graphic Designer.';
      return null;
    case 'education':
      if (v.length < 2 || v.length > 150 || !hasLetters(v, 2)) return 'Enter a real name (2 to 150 characters, with letters).';
      if (!/^[A-Za-z0-9 &(),.'/-]+$/.test(v)) return 'Use letters, numbers and basic punctuation only.';
      if (repeated(v) || gibberish(v)) return 'Please enter a real answer, e.g. BS Computer Science.';
      return null;
    case 'job':
      if (v.length < 2 || v.length > 100 || !hasLetters(v, 3)) return 'Enter a real company name (with letters).';
      if (!/^[A-Za-z0-9 &(),.'/-]+$/.test(v)) return 'Use letters, numbers and basic punctuation only.';
      if (repeated(v) || gibberish(v)) return 'Please enter a real company name.';
      return null;
    case 'year': {
      if (!/^\d{4}$/.test(v)) return 'Enter a 4-digit year, e.g. 2024.';
      const y = Number(v);
      const [ylo, yhi] = yearRange();
      if (y < ylo || y > yhi) return `Choose the year you completed it: ${ylo} to ${yhi}.`;
      return null;
    }
    case 'totalExperience':
    case 'experienceYears': {
      if (v === `${MAX_EXPERIENCE}+`) return null;
      if (/^\d+(\.\d+)?$/.test(v) && Number(v) > MAX_EXPERIENCE) return `Maximum is ${MAX_EXPERIENCE}. If you have more than ${MAX_EXPERIENCE} years, write ${MAX_EXPERIENCE}+.`;
      if (!/^\d{1,2}(\.\d)?$/.test(v)) return `Enter years as a number, e.g. 2, 2.5 or ${MAX_EXPERIENCE}+.`;
      return null;
    }
    case 'number':
      if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return 'Enter a valid number (0 or more).';
      return null;
    case 'degreeDetail': {
      const parts = v.split(' | ');
      if (parts.length !== 3) {
        if (!yearsIn(v).length) return 'Add the degree, the institute and the year.';
        return null; // older free-text answer
      }
      const [degree, institute, year] = parts.map((x) => x.trim());
      if (!inList(DEGREES, degree)) return 'Choose the degree name from the list.';
      if (!inList(UNIVERSITIES, institute)) return 'Choose the institute from the list.';
      if (!/^\d{4}$/.test(year)) return 'Choose the year.';
      return null;
    }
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
      if (items.some((s) => gibberish(s))) return 'Write real skill names, e.g. Photoshop, SQL, Communication.';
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
      if (!hasLetters(v, 3) || repeated(v) || gibberish(v)) return 'Please write real words, not random letters or numbers.';
      return null;
    case 'description':
      if (/\d/.test(v)) return 'Use words only, no numbers.';
      if (v.length > MAX_LONG) return `Answer must be ${MAX_LONG} characters or fewer.`;
      if (v.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w)).length < 3 || repeated(v) || gibberish(v)) return 'Please describe it in real words (at least 3 words).';
      return null;
    case 'text':
      if (v.length > MAX_TEXT) return `Answer must be ${MAX_TEXT} characters or fewer.`;
      if (repeated(v)) return 'Please enter a real answer.';
      return null;
    default:
      return null;
  }
}

const yearsIn = (v) => (str(v).match(/\b(19|20)\d{2}\b/g) || []).map(Number);
const BACHELOR_LEVEL = /bachelor|bachlour|bachelour|\bbs\b|\bbsc\b|\bba\b|\bbe\b|undergrad|graduat/;
const SCHOOL_LEVEL = /matric|o-level|intermediate|a-level|\bfsc\b|\bhssc\b|\bssc\b/;

// Requirement questions "Do you have X or a higher qualification?" (Yes / No / Currently studying)
// and their detail box "Degree name, institute and year".
function checkQualificationAnswers(fields, valueOf, qualification, completedYear, errors, birthYear = null) {
  const now = thisYear();
  fields
    .filter((f) => f.requirement_id && f.field_type === 'RADIO' && /qualification\?$/i.test(str(f.label)))
    .forEach((main) => {
      const answer = valueOf(main);
      const about = `${str(main.label)} ${str(main.help_text)}`.toLowerCase();
      const detail = fields.find((d) => d.requirement_id === main.requirement_id && d !== main && d.field_type === 'TEXT');
      if (!answer) return;

      if (answer === 'Yes' && STILL_STUDYING.includes(qualification) && !SCHOOL_LEVEL.test(about)) {
        errors[main.field_id] = `Your profile says your highest qualification is ${qualification}. Choose "Currently studying" or "No", or update My profile if you have finished a degree.`;
      }
      if (answer === 'Currently studying' && DEGREE_DONE.includes(qualification) && BACHELOR_LEVEL.test(about)) {
        errors[main.field_id] = `Your highest qualification is ${qualification}, so you have already finished this degree. Choose "Yes".`;
      }

      if (!detail || errors[detail.field_id]) return;
      const text = valueOf(detail);
      if (!text) return;
      if (answer === 'No') {
        errors[detail.field_id] = 'You answered "No" above, so leave this empty.';
        return;
      }
      const years = yearsIn(text);
      if (!years.length) {
        errors[detail.field_id] = 'Add the year too.';
        return;
      }
      const [lo, hi] = degreeYearRange(answer, completedYear);
      if (answer === 'Yes' && years.some((y) => y > now)) {
        errors[detail.field_id] = `You said you have this qualification, so the year must be ${now} or earlier.`;
      } else if (answer === 'Yes' && birthYear && years.some((y) => y < birthYear + 16)) {
        errors[detail.field_id] = `You were born in ${birthYear}, so this year is too early for a degree.`;
      } else if (answer === 'Yes' && completedYear && years.some((y) => y > completedYear)) {
        errors[detail.field_id] = `This year is after ${completedYear}, the year you completed your highest qualification. Check both years.`;
      } else if (years.some((y) => y < lo || y > hi)) {
        errors[detail.field_id] = answer === 'Currently studying'
          ? `You are still studying, so choose your expected year (${lo} to ${hi}).`
          : `Choose a year between ${lo} and ${hi}.`;
      }
    });
}

// All answers, including checks that compare two answers. answers = { [field_id]: value }
// ctx.birthYear: from the candidate's date of birth (profile). Used only to check what is possible,
// never sent to the AI and never used for scoring.
function ruleErrors(fields, answers, ctx = {}) {
  const errors = {};
  const birthYear = Number(ctx.birthYear) || null;
  const { age, maxWork, maxSkill } = limitsFor(birthYear);
  const valueOf = (f) => str(answers[f.field_id] ?? answers[String(f.field_id)]).trim();

  fields.forEach((f) => {
    const msg = checkOne(f, valueOf(f));
    if (msg) errors[f.field_id] = msg;
  });

  // Cross checks
  // The institute must fit the highest qualification: Intermediate -> a school or college, Bachelor's -> a university
  const qualOf = fields.find((f) => f.field_key === 'highest_qualification');
  const instField = fields.find((f) => kindOf(f) === 'institute');
  const qual = qualOf ? valueOf(qualOf) : '';
  if (qual && instField && valueOf(instField) && !errors[instField.field_id] && !inList(institutesFor(qual), valueOf(instField))) {
    errors[instField.field_id] = qual === 'Matric / O-Level' || qual === 'Intermediate / A-Level'
      ? `For ${qual.split(' /')[0]}, choose your school or college, not a university.`
      : `For a ${qual} qualification, choose your university or institute.`;
  }

  const total = fields.find((f) => f.field_key === 'total_experience');
  const grad = fields.find((f) => f.field_key === 'graduation_year');
  const totalYears = total && !errors[total.field_id] && valueOf(total) !== '' ? parseFloat(valueOf(total)) : null; // "45+" -> 45
  const gradYear = grad && !errors[grad.field_id] && valueOf(grad) !== '' ? Number(valueOf(grad)) : null;

  // Years with a software / skill can come from school, freelancing or hobby projects: counted from age 10.
  // Total work experience: counted from age 16. Years "in" a job area cannot exceed the total.
  const isSkillYears = (f) => /experience with /i.test(str(f.label));
  if (age !== null) {
    if (totalYears !== null && totalYears > maxWork) {
      errors[total.field_id] = `At your age (${age}), work experience can be at most ${maxWork} years (work is counted from age ${WORK_FROM_AGE}).`;
    }
    fields
      .filter((f) => kindOf(f) === 'experienceYears' && isSkillYears(f) && !errors[f.field_id] && valueOf(f) !== '')
      .forEach((f) => {
        if (parseFloat(valueOf(f)) > maxSkill) {
          errors[f.field_id] = `At your age (${age}), experience with a software or skill can be at most ${maxSkill} years (counted from age ${SKILL_FROM_AGE}).`;
        }
      });
  }

  // Level "None" in a skill means no experience with it
  fields
    .filter((f) => kindOf(f) === 'experienceYears' && isSkillYears(f) && f.requirement_id && !errors[f.field_id] && parseFloat(valueOf(f)) > 0)
    .forEach((f) => {
      const level = fields.find((l) => l.requirement_id === f.requirement_id && l.field_type === 'RADIO');
      if (level && valueOf(level) === 'None') {
        errors[f.field_id] = 'You chose "None" as your level above, so write 0 here (or choose your real level).';
      }
    });

  if (totalYears !== null && !errors[total.field_id]) {
    fields
      .filter((f) => kindOf(f) === 'experienceYears' && !isSkillYears(f) && !errors[f.field_id] && valueOf(f) !== '')
      .forEach((f) => {
        if (parseFloat(valueOf(f)) > totalYears) {
          errors[f.field_id] = `Cannot be more than your total work experience (${totalYears} years).`;
        }
      });
  }

  const qualField = fields.find((f) => f.field_key === 'highest_qualification');
  const qualification = qualField ? valueOf(qualField) : '';

  // The year the highest qualification was completed must fit the age
  if (grad && gradYear !== null && birthYear && qualification) {
    const [lo] = qualificationYearRange(birthYear, qualification);
    if (gradYear < lo) {
      errors[grad.field_id] = `You were born in ${birthYear}, so ${qualification} could be completed in ${lo} at the earliest.`;
    }
  }

  // "Do you have <qualification>?" must agree with the profile and with its own year
  checkQualificationAnswers(fields, valueOf, qualification, gradYear, errors, birthYear);

  // Without a date of birth (older profiles): experience must make sense next to the qualification year
  if (age === null && totalYears !== null && gradYear !== null && !errors[grad.field_id] && !errors[total.field_id]) {
    const possible = Math.max(0, thisYear() - gradYear) + WORK_BEFORE_GRAD;
    if (totalYears > possible) {
      errors[total.field_id] = `You completed your highest qualification in ${gradYear}, so total work experience can be at most ${possible} years.`;
    }
  }
  return errors;
}

module.exports = {
  cleanInput, ruleErrors, kindOf, yearOptions, yearRange, degreeYearRange, limitsFor, qualificationYearRange,
  MAX_EXPERIENCE, STILL_STUDYING, MIN_AGE_FOR, AGE_MIN, AGE_MAX,
};
