CREATE TABLE IF NOT EXISTS measurements (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL CHECK (length(day) = 10 AND date(day, '+0 days') IS day),
  weight REAL NOT NULL CHECK (weight > 0 AND weight < 1000),
  fat REAL CHECK (fat > 0 AND fat < 100),
  photo TEXT CHECK (photo GLOB 'asset/?*' AND instr(substr(photo, 7), '/') = 0)
) STRICT;

CREATE INDEX IF NOT EXISTS measurements_by_day ON measurements(day);

CREATE TABLE IF NOT EXISTS workouts (
  id INTEGER PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  day TEXT NOT NULL CHECK (length(day) = 10 AND date(day, '+0 days') IS day),
  clock TEXT NOT NULL CHECK (clock GLOB '[0-2][0-9]:[0-5][0-9]' AND clock < '24:00'),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  UNIQUE (day, clock)
) STRICT;

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE CHECK (path GLOB 'asset/?*.mp4'),
  photos INTEGER NOT NULL CHECK (photos > 0),
  created TEXT NOT NULL DEFAULT (datetime('now','localtime'))
) STRICT;
