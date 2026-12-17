CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE followups (
  id INTEGER PRIMARY KEY, customer INTEGER NOT NULL REFERENCES customers(id),
  activity TEXT NOT NULL, channel TEXT NOT NULL
);
INSERT INTO customers VALUES (1,'North Mill'), (2,'Sun Harbor');
INSERT INTO followups(customer,activity,channel) VALUES
  (1,'Request samples','Call'), (2,'Send quote','Email');
