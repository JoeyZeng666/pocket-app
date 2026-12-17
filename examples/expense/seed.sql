CREATE TABLE expenses (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category TEXT NOT NULL CHECK (length(trim(category)) > 0),
  spent_on TEXT NOT NULL CHECK (date(spent_on, '+0 days') IS spent_on),
  receipt TEXT,
  note TEXT
) STRICT;
CREATE INDEX expenses_by_date ON expenses(spent_on, id);

-- Offsets are capped at the start of the month, even on the first day.
WITH purchases(days_ago, title, cents, category, receipt) AS (VALUES
  (16, '橡树街房租', 124000, '居家', NULL),
  (15, '地铁月卡', 7200, '交通', NULL),
  (13, '港湾市场', 7430, '日用', NULL),
  (11, '健身房会员', 4500, '健康', NULL),
  (9, '码头影院', 2800, '休闲', NULL),
  (8, '六月咖啡', 680, '餐饮', NULL),
  (7, '电费', 8661, '居家', NULL),
  (6, '公园药房', 1942, '健康', NULL),
  (5, '周末车票', 4230, '交通', NULL),
  (4, '西城书店', 3610, '购物', NULL),
  (3, '米娜小厨', 5850, '餐饮', NULL),
  (2, '陶艺课', 7800, '休闲', NULL),
  (1, '港湾市场', 9285, '日用', 'asset/2ce67bb5c5964d878e7aed7965fb6f21.png'),
  (0, '六月咖啡', 1150, '餐饮', 'asset/161dfc057024420595ce3e34d04000f3.png')
)
INSERT INTO expenses(title, amount_cents, category, spent_on, receipt, note)
SELECT title, cents, category, max(date('now','localtime','start of month'), date('now','localtime', '-' || days_ago || ' days')), receipt,
       CASE days_ago WHEN 0 THEN '馥芮白和可颂' WHEN 1 THEN '朋友聚餐' WHEN 5 THEN '去海边的往返车票' END
FROM purchases;

WITH history(month_offset, groceries, dining, travel) AS (VALUES
  (5, 29850, 14570, 7200), (4, 32525, 16200, 19100),
  (3, 28640, 12350, 8100), (2, 37210, 19450, 25470), (1, 32940, 18020, 12800)
), items(day_offset, title, category) AS (VALUES
  (0, '橡树街房租', '居家'), (2, '地铁和火车', '交通'),
  (10, '生鲜配送', '日用'), (19, '周末聚餐', '餐饮')
)
INSERT INTO expenses(title, amount_cents, category, spent_on)
SELECT title, CASE category WHEN '居家' THEN 124000 WHEN '交通' THEN travel WHEN '日用' THEN groceries ELSE dining END,
       category, date('now','localtime','start of month','-' || month_offset || ' months','+' || day_offset || ' days')
FROM history CROSS JOIN items;

CREATE TABLE budgets (
  month TEXT PRIMARY KEY CHECK (strftime('%Y-%m', month || '-01') IS month),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
) STRICT;
INSERT INTO budgets(month, amount_cents) VALUES (strftime('%Y-%m','now','localtime'), 260000);
