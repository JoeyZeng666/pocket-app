CREATE TABLE jobs (
  id INTEGER PRIMARY KEY, company TEXT NOT NULL UNIQUE,
  stage TEXT NOT NULL DEFAULT 'Applied', resume TEXT
);
INSERT INTO jobs(company,stage) VALUES ('Nova Labs','Applied'), ('City Loom','Interview');
