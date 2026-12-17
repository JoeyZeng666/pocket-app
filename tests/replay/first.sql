CREATE TABLE IF NOT EXISTS expenses(
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(trim(title))>0),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  category TEXT NOT NULL CHECK(category IN ('Food','Travel')),
  spent_month TEXT NOT NULL CHECK(length(spent_month)=7),
  receipt_path TEXT
);
