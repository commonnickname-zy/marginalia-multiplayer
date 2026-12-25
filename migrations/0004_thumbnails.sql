-- Stage 6.5: one small cover picture per book, kept apart so shelf listings stay light.
CREATE TABLE book_thumbnail (
  book_id TEXT PRIMARY KEY REFERENCES book (id),
  data BLOB NOT NULL,
  added_by TEXT NOT NULL REFERENCES member (id),
  created_at TEXT NOT NULL
);
