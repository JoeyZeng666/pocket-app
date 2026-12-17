CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  path TEXT NOT NULL CHECK (path GLOB 'asset/?*')
) STRICT;
INSERT INTO photos(title,path) VALUES
  ('潮汐', 'asset/c0fc0c7d3bca46c3b5abcba6a70dfe75.png'),
  ('沙丘漫步', 'asset/a32d240be06e434f88f1664a10dd4285.png'),
  ('山间暮色', 'asset/de342684a3bf47f99b1881009fe0888f.png');
