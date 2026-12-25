-- Stage 6: fixed-window rate limiting. One row counts the hits of one bucket in one window.
-- A bucket name carries a kind and a hashed subject (a member id or a hashed client address), so no
-- raw network address is stored. Old windows are deleted whenever a new window starts.

CREATE TABLE rate_limit (
  bucket TEXT NOT NULL,
  window_start TEXT NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY (bucket, window_start)
);

CREATE INDEX rate_limit_window ON rate_limit (window_start);
