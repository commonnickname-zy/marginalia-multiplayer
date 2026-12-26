-- A link that signs an existing member back in: their id. NULL for an invitation, which makes a
-- new member. One table for both, so expiry, single use and hashing cannot come to differ.
ALTER TABLE invitation ADD COLUMN member_id TEXT REFERENCES member (id);
