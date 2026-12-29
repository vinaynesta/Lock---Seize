-- Roadmap 6.5: Lock accounts are for adults only (decisions §32). Sign-up asks for a date of birth
-- without showing the age limit (neutral age screening), checks it, and keeps only the time the check
-- passed. The date of birth itself is never stored. Accounts created before this rule keep NULL.
ALTER TABLE users ADD COLUMN adult_confirmed_at TIMESTAMPTZ;
