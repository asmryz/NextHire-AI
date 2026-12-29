-- migration_006_profile_age.sql
-- Date of birth and the year the highest qualification was completed, in the candidate profile.
-- Used only to check that experience answers are possible (never sent to the AI, never scored).
-- Safe to run more than once. Existing rows get NULL: those candidates complete the profile again before applying.
ALTER TABLE candidate_profile ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE candidate_profile ADD COLUMN IF NOT EXISTS qualification_year SMALLINT;
