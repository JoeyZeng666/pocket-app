CREATE TABLE stops (
  id INTEGER PRIMARY KEY,
  place TEXT NOT NULL CHECK(length(trim(place)) BETWEEN 1 AND 60),
  visited TEXT NOT NULL CHECK(date(visited,'+0 days') IS visited),
  category TEXT NOT NULL CHECK(length(trim(category)) > 0),
  cents INTEGER NOT NULL CHECK(cents BETWEEN 0 AND 99999999),
  photo TEXT NOT NULL CHECK(photo GLOB 'asset/?*' AND (lower(photo) GLOB '*.jpg' OR lower(photo) GLOB '*.jpeg' OR lower(photo) GLOB '*.png' OR lower(photo) GLOB '*.webp'))
) STRICT;
CREATE TABLE prints (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  paper TEXT NOT NULL,
  path TEXT UNIQUE NOT NULL CHECK(path GLOB 'asset/?*.jpg'),
  frames TEXT NOT NULL CHECK(json_valid(frames)),
  stops INTEGER NOT NULL CHECK(stops > 0),
  cents INTEGER,
  bytes INTEGER NOT NULL CHECK(bytes > 0),
  created TEXT NOT NULL DEFAULT (datetime('now','localtime'))
) STRICT;
INSERT INTO stops(place, visited, category, cents, photo) VALUES
 ('江之电 · 镰仓高校前', '2026-06-14', '交通', 3200, 'asset/train.jpg'),
 ('长谷寺 · 绣球小径', '2026-06-15', '门票', 2400, 'asset/flowers.jpg'),
 ('七里滨 · 落日海岸', '2026-06-16', '餐饮', 8650, 'asset/shore.jpg');
