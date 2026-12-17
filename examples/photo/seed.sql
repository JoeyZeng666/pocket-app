CREATE TABLE IF NOT EXISTS exports (
  id INTEGER PRIMARY KEY,
  original TEXT NOT NULL CHECK (original GLOB 'asset/?*'),
  path TEXT NOT NULL UNIQUE CHECK (path GLOB 'asset/?*.jpg' AND path <> original),
  ratio TEXT NOT NULL CHECK (ratio IN ('1:1', '4:3', '3:2', '16:9', '9:16')),
  quality INTEGER NOT NULL CHECK (quality BETWEEN 1 AND 95),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2560),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2560),
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
