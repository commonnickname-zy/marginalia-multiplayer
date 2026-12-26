-- Pictures pasted into notes and replies, redrawn small by the browser. Kept apart from the comments
-- so that listing threads never reads the data. Erased with the comment they belong to.
CREATE TABLE comment_image (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES comment (id),
  position INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('image/png', 'image/jpeg')),
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  data BLOB NOT NULL
);

CREATE INDEX comment_image_comment ON comment_image (comment_id, position);
