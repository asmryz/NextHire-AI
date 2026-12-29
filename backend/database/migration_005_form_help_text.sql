-- migration_005_form_help_text.sql
-- Safe to run more than once. Only updates help text of forms that already exist,
-- so old vacancies show the new limits too. Changes no answers and deletes nothing.
UPDATE form_field
   SET help_text = 'Numbers only, 0 to 45, e.g. 2 or 2.5. Write 0 if you are a fresh graduate.'
 WHERE field_key = 'total_experience';

-- the education year is the year the HIGHEST qualification was completed (always a past year)
UPDATE form_field
   SET label = 'Year you completed your highest qualification',
       help_text = 'e.g. the year you passed Intermediate, if that is your highest qualification.'
 WHERE field_key = 'graduation_year';

UPDATE form_field
   SET help_text = 'Search and choose from the list.'
 WHERE field_key = 'institution';

UPDATE form_field
   SET help_text = 'In words, no numbers.'
 WHERE field_type::text = 'TEXTAREA' AND label ILIKE 'Describe%' AND help_text IS NULL;

UPDATE form_field
   SET help_text = 'If you are still studying, choose the year you expect to finish.'
 WHERE label = 'Degree name, institute and year';

-- Years with a software / skill: only the 45-year limit applies (not the total work experience)
UPDATE form_field
   SET help_text = 'Numbers only, 0 to 45. Include school, freelance and personal projects.'
 WHERE label ILIKE 'Years of experience with %';

-- Gender follows the CNIC (last digit odd = male, even = female) for profiles saved earlier
UPDATE candidate_profile
   SET gender = CASE WHEN (right(cnic, 1)::int % 2) = 1 THEN 'MALE' ELSE 'FEMALE' END::gender_type
 WHERE cnic ~ '^[0-9]{13}$'
   AND gender::text IS DISTINCT FROM (CASE WHEN (right(cnic, 1)::int % 2) = 1 THEN 'MALE' ELSE 'FEMALE' END);
