

const { STILL_ACTIVE } = require('../utils/vacancyStatus');
const { pool } = require('../config/db');
const { uploadProfilePicture, deleteImage } = require('../utils/cloudinary');
const { cleanPhone, genderFromCnic } = require('../utils/validators');
const { CITIES } = require('../utils/pakistan');
const { AGE_MIN, AGE_MAX, qualificationYearRange } = require('../utils/answerRules');
const { profileStatus, getProfileStatus, PROFILE_INCOMPLETE_MESSAGE } = require('../utils/profile');

const GENDERS = ['MALE', 'FEMALE', 'OTHER']; 
const toInt = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const formatCnic = (c) => (c && c.length === 13 ? `${c.slice(0, 5)}-${c.slice(5, 12)}-${c.slice(12)}` : c);

// ================================================================ PROFILE

async function loadProfile(userId) {
  const { rows } = await pool.query(
    `SELECT u.user_id, u.full_name, u.email, u.profile_picture_url,
            p.cnic, p.phone, p.address, p.city, p.gender, p.highest_qualification, p.updated_at,
            p.qualification_year, to_char(p.date_of_birth, 'YYYY-MM-DD') AS date_of_birth
       FROM users u
       LEFT JOIN candidate_profile p ON p.user_id = u.user_id
      WHERE u.user_id = $1`,
    [userId]
  );
  const p = rows[0];
  if (!p) return null;
  const { completeness, missing } = profileStatus(p);
  return {
    ...p,
    cnic: formatCnic(p.cnic),
    // the CNIC decides (last digit odd = male, even = female); older profiles may have saved another value
    gender: genderFromCnic(p.cnic) || (p.gender && p.gender !== 'NOT_SPECIFIED' ? p.gender : ''),
    completeness,
    missing, // labels of empty fields, e.g. ['City', 'Profile picture']
  };
}

// GET /api/candidate/profile
async function getProfile(req, res) {
  try {
    const profile = await loadProfile(req.user.user_id);
    if (!profile) return res.status(404).json({ message: 'Profile not found.' });
    return res.json({ profile });
  } catch (err) {
    console.error('getProfile:', err);
    return res.status(500).json({ message: 'Unable to load your profile. Please refresh.' });
  }
}


// Body: full_name, phone, address, city, gender, highest_qualification
async function updateProfile(req, res) {
  const b = req.body || {};
  const errors = {};
  const fullName = String(b.full_name || '').trim();
  const phone = String(b.phone || '').trim();
  const address = b.address ? String(b.address).trim() : null;
  const city = b.city ? String(b.city).trim() : null;
  const qualification = b.highest_qualification ? String(b.highest_qualification).trim() : null;
  const gender = GENDERS.includes(b.gender) ? b.gender : null;
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date_of_birth || '')) ? String(b.date_of_birth) : null;
  const qualYear = /^\d{4}$/.test(String(b.qualification_year || '')) ? Number(b.qualification_year) : null;

  if (!fullName) errors.full_name = 'This field is required.';
  else if (fullName.length > 100) errors.full_name = 'Name must be 100 characters or fewer.';
  if (!phone) errors.phone = 'This field is required.';
  else if (!/^03\d{9}$/.test(cleanPhone(phone))) errors.phone = 'Enter an 11-digit mobile number starting with 03.';
  if (!gender) errors.gender = 'Please select your gender.';
  if (!city) errors.city = 'This field is required.';
  else if (!CITIES.some((c) => c.toLowerCase() === city.toLowerCase())) errors.city = 'Choose your city from the list.';
  if (!address) errors.address = 'This field is required.';
  if (!qualification) errors.highest_qualification = 'This field is required.';
  if (address && address.length > 255) errors.address = 'Address must be 255 characters or fewer.';
  if (city && city.length > 60) errors.city = 'City must be 60 characters or fewer.';
  if (qualification && qualification.length > 100) errors.highest_qualification = 'Must be 100 characters or fewer.';
  // Age and qualification year: only used to check that experience answers are possible
  const born = dob ? new Date(`${dob}T00:00:00`) : null;
  const age = born && !Number.isNaN(born.getTime()) ? new Date().getFullYear() - born.getFullYear() : null;
  if (!dob) errors.date_of_birth = 'Please enter your date of birth.';
  else if (age === null || age < AGE_MIN || age > AGE_MAX) errors.date_of_birth = `Age must be between ${AGE_MIN} and ${AGE_MAX} years.`;
  if (!qualYear) errors.qualification_year = 'Choose the year you completed your highest qualification.';
  else if (age !== null && qualification) {
    const [lo, hi] = qualificationYearRange(born.getFullYear(), qualification);
    if (qualYear < lo || qualYear > hi) errors.qualification_year = `Choose a year between ${lo} and ${hi} for ${qualification}.`;
  }
  if (Object.keys(errors).length) {
    return res.status(400).json({ message: 'Please correct the highlighted fields.', errors });
  }

  // Gender must match the CNIC (last digit odd = male, even = female)
  const own = await pool.query('SELECT cnic FROM candidate_profile WHERE user_id = $1', [req.user.user_id]);
  const cnicGender = genderFromCnic(own.rows[0]?.cnic);
  if (cnicGender && gender !== cnicGender) {
    return res.status(400).json({
      message: 'Please correct the highlighted fields.',
      errors: { gender: `Your CNIC shows ${cnicGender === 'MALE' ? 'Male' : 'Female'}. Please choose that.` },
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE users SET full_name = $1 WHERE user_id = $2', [fullName, req.user.user_id]);
    // Upsert: older accounts may not have a profile row yet
    await client.query(
      `INSERT INTO candidate_profile (user_id, phone, address, city, gender, highest_qualification,
                                      qualification_year, date_of_birth, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (user_id) DO UPDATE
          SET phone = EXCLUDED.phone, address = EXCLUDED.address, city = EXCLUDED.city,
              gender = EXCLUDED.gender, highest_qualification = EXCLUDED.highest_qualification,
              qualification_year = EXCLUDED.qualification_year, date_of_birth = EXCLUDED.date_of_birth`,
      [req.user.user_id, cleanPhone(phone), address, city, gender, qualification, qualYear, dob]
    );
    await client.query('COMMIT');
    return res.json({ message: 'Profile saved.', profile: await loadProfile(req.user.user_id) });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('updateProfile:', err);
    return res.status(500).json({ message: 'Profile could not be saved. Please try again.' });
  } finally {
    client.release();
  }
}

// POST /api/candidate/profile/picture   (multipart form, field name "picture")
async function uploadPicture(req, res) {
  if (!req.file) return res.status(400).json({ message: 'Please choose an image (JPG, PNG or WEBP, max 2 MB).' });
  try {
    const result = await uploadProfilePicture(req.file.buffer, req.user.user_id);
    // ?v= makes browsers show the new picture instead of the cached old one
    const url = `${result.secure_url}?v=${result.version}`;
    await pool.query(
      'UPDATE users SET profile_picture_url = $1, profile_picture_public_id = $2 WHERE user_id = $3',
      [url, result.public_id, req.user.user_id]
    );
    return res.json({ message: 'Profile picture updated.', profile_picture_url: url });
  } catch (err) {
    console.error('uploadPicture:', err.message || err);
    return res.status(500).json({ message: 'Picture could not be uploaded. Please try again.' });
  }
}

// DELETE /api/candidate/profile/picture
async function removePicture(req, res) {
  try {
    const { rows } = await pool.query('SELECT profile_picture_public_id FROM users WHERE user_id = $1', [req.user.user_id]);
    const publicId = rows[0]?.profile_picture_public_id;
    if (publicId) await deleteImage(publicId).catch((e) => console.error('cloudinary destroy:', e.message));
    await pool.query(
      'UPDATE users SET profile_picture_url = NULL, profile_picture_public_id = NULL WHERE user_id = $1',
      [req.user.user_id]
    );
    return res.json({ message: 'Profile picture removed.', profile_picture_url: null });
  } catch (err) {
    console.error('removePicture:', err);
    return res.status(500).json({ message: 'Picture could not be removed. Please try again.' });
  }
}

// ================================================================ VACANCIES

// The candidate's current active application, if any (BR-12)
async function findActiveApplication(userId) {
  const { rows } = await pool.query(
    `SELECT a.application_id, a.vacancy_id, a.stage, v.title
       FROM application a JOIN vacancy v ON v.vacancy_id = a.vacancy_id
      WHERE a.candidate_id = $1 AND ${STILL_ACTIVE}
      ORDER BY a.submitted_at DESC LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

// A vacancy is "open for applications" when OPEN and today is inside start/end date
const OPEN_NOW = `v.status = 'OPEN'
  AND (v.start_date IS NULL OR v.start_date <= CURRENT_DATE)
  AND (v.end_date IS NULL OR v.end_date >= CURRENT_DATE)`;

// GET /api/candidate/vacancies?search=&department_id=&page=1&limit=9
async function listOpenVacancies(req, res) {
  const search = req.query.search ? String(req.query.search).trim() : null;
  const departmentId = toInt(req.query.department_id);
  const page = toInt(req.query.page) || 1;
  const limit = Math.min(toInt(req.query.limit) || 9, 30);

  try {
    const [list, active, profile] = await Promise.all([
      pool.query(
        `SELECT v.vacancy_id, v.title, v.location, d.name AS department, v.department_id,
                LEFT(COALESCE(v.description, ''), 180) AS summary,
                to_char(v.start_date, 'YYYY-MM-DD') AS start_date,
                to_char(v.end_date, 'YYYY-MM-DD') AS end_date,
                EXISTS (SELECT 1 FROM application a
                         WHERE a.vacancy_id = v.vacancy_id AND a.candidate_id = $1) AS has_applied,
                COUNT(*) OVER()::int AS total_count
           FROM vacancy v JOIN department d ON d.department_id = v.department_id
          WHERE ${OPEN_NOW}
            AND ($2::text IS NULL OR v.title ILIKE '%' || $2 || '%' OR d.name ILIKE '%' || $2 || '%')
            AND ($3::int IS NULL OR v.department_id = $3)
          ORDER BY v.end_date NULLS LAST, v.vacancy_id DESC
          LIMIT $4 OFFSET $5`,
        [req.user.user_id, search, departmentId, limit, (page - 1) * limit]
      ),
      findActiveApplication(req.user.user_id),
      getProfileStatus(pool, req.user.user_id),
    ]);

    const total = list.rows[0]?.total_count || 0;
    return res.json({
      vacancies: list.rows.map(({ total_count, ...v }) => v),
      active_application: active,
      profile_completeness: profile.completeness,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('listOpenVacancies:', err);
    return res.status(500).json({ message: 'Unable to load vacancies. Please refresh.' });
  }
}

// GET /api/candidate/vacancies/:id
async function getOpenVacancy(req, res) {
  const id = toInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Vacancy not found.' });

  try {
    const { rows } = await pool.query(
      `SELECT v.vacancy_id, v.title, v.description, v.location, v.status, d.name AS department,
              to_char(v.start_date, 'YYYY-MM-DD') AS start_date,
              to_char(v.end_date, 'YYYY-MM-DD') AS end_date,
              (${OPEN_NOW}) AS is_open_now
         FROM vacancy v JOIN department d ON d.department_id = v.department_id
        WHERE v.vacancy_id = $1 AND v.status IN ('OPEN', 'CLOSED', 'FILLED')`,
      [id]
    );
    const vacancy = rows[0];
    if (!vacancy) return res.status(404).json({ message: 'Vacancy not found.' });

    const [reqs, fields, applied, active, profile] = await Promise.all([
      // Weightage is internal to HR and is not shown to candidates
      pool.query(
        `SELECT requirement_id, req_type, name, min_value, is_mandatory
           FROM vacancy_requirement WHERE vacancy_id = $1 ORDER BY is_mandatory DESC, requirement_id`,
        [id]
      ),
      pool.query(
        `SELECT field_id, requirement_id, field_key, section, label, field_type, is_required, options, help_text, display_order
           FROM form_field WHERE vacancy_id = $1 ORDER BY display_order, field_id`,
        [id]
      ),
      pool.query(
        `SELECT application_id, stage, submitted_at FROM application
          WHERE vacancy_id = $1 AND candidate_id = $2`,
        [id, req.user.user_id]
      ),
      findActiveApplication(req.user.user_id),
      getProfileStatus(pool, req.user.user_id),
    ]);

    const myApplication = applied.rows[0] || null;
    let canApply = true;
    let reason = null;
    if (myApplication) {
      canApply = false;
      reason = 'You have already applied for this vacancy.';
    } else if (!vacancy.is_open_now) {
      canApply = false;
      reason = 'This vacancy is no longer accepting applications.';
    } else if (active) {
      canApply = false;
      reason = 'You already have an active application. You can apply for another vacancy after its closing date.';
    } else if (profile.completeness < 100) {
      canApply = false;
      reason = PROFILE_INCOMPLETE_MESSAGE;
    }

    return res.json({
      vacancy: { ...vacancy, requirements: reqs.rows, form_fields: fields.rows },
      my_application: myApplication,
      can_apply: canApply,
      reason,
      profile: { completeness: profile.completeness, missing: profile.missing },
    });
  } catch (err) {
    console.error('getOpenVacancy:', err);
    return res.status(500).json({ message: 'Unable to load the vacancy. Please refresh.' });
  }
}

module.exports = {
  getProfile,
  updateProfile,
  uploadPicture,
  removePicture,
  listOpenVacancies,
  getOpenVacancy,
  _private: { formatCnic },
};
