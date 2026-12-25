-- Stage 4: library, membership, invitations, sessions and the shared shelf.
-- Timestamps are ISO-8601 UTC strings (fixed format, so they sort and compare as text).
-- Only hashes of invitation and session tokens are stored.

CREATE TABLE library (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE member (
  id TEXT PRIMARY KEY,
  library_id TEXT NOT NULL REFERENCES library (id),
  pseudonym TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

-- A pseudonym stays reserved after revocation so nobody can impersonate a former member.
CREATE UNIQUE INDEX member_pseudonym ON member (library_id, lower(pseudonym));

CREATE TABLE invitation (
  id TEXT PRIMARY KEY,
  library_id TEXT NOT NULL REFERENCES library (id),
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  expires_at TEXT NOT NULL,
  redeemed_at TEXT,
  redeemed_by TEXT REFERENCES member (id),
  -- NULL for the owner invitation created by the bootstrap script.
  created_by TEXT REFERENCES member (id),
  created_at TEXT NOT NULL
);

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES member (id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX session_member ON session (member_id);

CREATE TABLE book (
  id TEXT PRIMARY KEY,
  library_id TEXT NOT NULL REFERENCES library (id),
  title TEXT NOT NULL,
  author TEXT,
  file_sha256 TEXT NOT NULL,
  added_by TEXT NOT NULL REFERENCES member (id),
  created_at TEXT NOT NULL,
  UNIQUE (library_id, file_sha256)
);
