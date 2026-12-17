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
  (16, 'Oak Street rent', 124000, 'Home', NULL),
  (15, 'Metro pass', 7200, 'Transport', NULL),
  (13, 'Harbor Market', 7430, 'Groceries', NULL),
  (11, 'Studio membership', 4500, 'Health', NULL),
  (9, 'North Pier Cinema', 2800, 'Leisure', NULL),
  (8, 'June Coffee', 680, 'Dining', NULL),
  (7, 'Electric bill', 8661, 'Home', NULL),
  (6, 'Parkside Pharmacy', 1942, 'Health', NULL),
  (5, 'Weekend rail ticket', 4230, 'Transport', NULL),
  (4, 'West End Books', 3610, 'Shopping', NULL),
  (3, 'Mina''s Kitchen', 5850, 'Dining', NULL),
  (2, 'Clay workshop', 7800, 'Leisure', NULL),
  (1, 'Harbor Market', 9285, 'Groceries', 'asset/2ce67bb5c5964d878e7aed7965fb6f21.png'),
  (0, 'June Coffee', 1150, 'Dining', 'asset/161dfc057024420595ce3e34d04000f3.png')
)
INSERT INTO expenses(title, amount_cents, category, spent_on, receipt, note)
SELECT title, cents, category, max(date('now','localtime','start of month'), date('now','localtime', '-' || days_ago || ' days')), receipt,
       CASE days_ago WHEN 0 THEN 'Flat white and croissant' WHEN 1 THEN 'Dinner with friends' WHEN 5 THEN 'Round trip to the coast' END
FROM purchases;

WITH history(month_offset, groceries, dining, travel) AS (VALUES
  (5, 29850, 14570, 7200), (4, 32525, 16200, 19100),
  (3, 28640, 12350, 8100), (2, 37210, 19450, 25470), (1, 32940, 18020, 12800)
), items(day_offset, title, category) AS (VALUES
  (0, 'Oak Street rent', 'Home'), (2, 'Metro and rail', 'Transport'),
  (10, 'Grocery delivery', 'Groceries'), (19, 'Dinner club', 'Dining')
)
INSERT INTO expenses(title, amount_cents, category, spent_on)
SELECT title, CASE category WHEN 'Home' THEN 124000 WHEN 'Transport' THEN travel WHEN 'Groceries' THEN groceries ELSE dining END,
       category, date('now','localtime','start of month','-' || month_offset || ' months','+' || day_offset || ' days')
FROM history CROSS JOIN items;
