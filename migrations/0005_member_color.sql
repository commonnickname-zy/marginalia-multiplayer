-- The colour a member chose for their name and marks, as #rrggbb.
-- NULL until they choose: the app then gives them one that follows from their id.
ALTER TABLE member ADD COLUMN color TEXT;
