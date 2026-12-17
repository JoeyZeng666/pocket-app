CREATE TABLE tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
) STRICT;
INSERT INTO tasks(title,done) VALUES
  ('去图书馆还书',1), ('取新车灯',0),
  ('预订周六的晚餐',0), ('把车次发给小林',1),
  ('给阳台上的薄荷浇水',0);
