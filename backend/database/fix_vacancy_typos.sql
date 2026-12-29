-- fix_vacancy_typos.sql  (optional, run once in the Neon SQL editor)
-- Fixes spelling mistakes that HR typed into existing vacancies. Only text is changed;
-- no row is deleted and answers stay as they are. Safe to run more than once.
UPDATE vacancy SET location = REPLACE(location, 'Lahoreoo', 'Lahore') WHERE location LIKE '%Lahoreoo%';

UPDATE vacancy_requirement SET name = REPLACE(name, 'sceince', 'science') WHERE name LIKE '%sceince%';
UPDATE vacancy_requirement SET name = REPLACE(name, 'illulator', 'Illustrator') WHERE name LIKE '%illulator%';
UPDATE vacancy_requirement SET min_value = REPLACE(min_value, 'Bachlour', 'Bachelor') WHERE min_value LIKE '%Bachlour%';
UPDATE vacancy_requirement SET min_value = REPLACE(min_value, 'Experencie', 'Expert') WHERE min_value LIKE '%Experencie%';

-- the questions in the forms that were built from those requirements
UPDATE form_field SET label = REPLACE(REPLACE(label, 'sceince', 'science'), 'illulator', 'Illustrator')
 WHERE label LIKE '%sceince%' OR label LIKE '%illulator%';
UPDATE form_field SET help_text = REPLACE(REPLACE(help_text, 'Bachlour', 'Bachelor'), 'Experencie', 'Expert')
 WHERE help_text LIKE '%Bachlour%' OR help_text LIKE '%Experencie%';
