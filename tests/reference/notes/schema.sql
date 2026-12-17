CREATE TABLE notes (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, category TEXT NOT NULL
);
INSERT INTO notes(title,body,category) VALUES
  ('Grove','Bring a compass','Travel'), ('Ideas','Sketch a logo','Design');
