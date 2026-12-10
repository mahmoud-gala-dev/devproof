-- A validation only counts for the exact tour content it checked, so the row
-- records the hash it ran against. Publishing compares it with the version's
-- current content_hash; a NULL (an older row) never counts as a match.
ALTER TABLE tour_validations ADD COLUMN IF NOT EXISTS content_hash text;
