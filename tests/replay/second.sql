CREATE TABLE IF NOT EXISTS budgets(
  id INTEGER PRIMARY KEY,
  budget_month TEXT NOT NULL UNIQUE CHECK(length(budget_month)=7),
  budget_cents INTEGER NOT NULL CHECK(budget_cents > 0)
);
