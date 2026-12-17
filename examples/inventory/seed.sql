CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK(length(trim(name))>0),
  opening INTEGER NOT NULL CHECK(opening BETWEEN 0 AND 99999999),
  minimum INTEGER NOT NULL CHECK(minimum BETWEEN 0 AND 99999999),
  image TEXT CHECK(image GLOB 'asset/?*')
) STRICT;
CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  product INTEGER NOT NULL REFERENCES products(id),
  delta INTEGER NOT NULL CHECK(delta<>0),
  balance INTEGER NOT NULL CHECK(balance BETWEEN 0 AND 99999999),
  note TEXT,
  created TEXT NOT NULL DEFAULT (datetime('now','localtime'))
) STRICT;
CREATE INDEX movements_product ON movements(product,id);
CREATE VIEW stock AS
  SELECT p.*,coalesce((SELECT balance FROM movements WHERE product=p.id ORDER BY id DESC LIMIT 1),p.opening) AS qty
  FROM products p;
INSERT INTO products(name,opening,minimum) VALUES
  ('浅烘拼配豆 · 250g',24,10), ('挂耳咖啡 · 10 包',8,12), ('玻璃分享壶',5,3), ('手冲滤纸 · 100 张',18,8);
INSERT INTO movements(product,delta,balance,note) VALUES (1,-4,20,'门店领用'), (2,-3,5,'周末市集');
