CREATE TABLE contacts (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, team TEXT NOT NULL
);
INSERT INTO contacts(name,email,team) VALUES
  ('Ada Moss','ada@example.test','Studio'), ('Finn Lake','finn@example.test','Field');
