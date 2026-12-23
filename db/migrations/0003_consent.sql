ALTER TABLE studios ADD COLUMN terms_agreed_at TEXT;
ALTER TABLE studios ADD COLUMN legal_version TEXT NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN health_agreed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN agreed_at TEXT;
ALTER TABLE members ADD COLUMN legal_version TEXT NOT NULL DEFAULT '';
ALTER TABLE trial_bookings ADD COLUMN health_agreed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trial_bookings ADD COLUMN agreed_at TEXT;
ALTER TABLE trial_bookings ADD COLUMN legal_version TEXT NOT NULL DEFAULT '';
