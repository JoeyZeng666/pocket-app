CREATE TABLE stock (
  id INTEGER PRIMARY KEY, item TEXT NOT NULL UNIQUE,
  units INTEGER NOT NULL CHECK(units>=0), minimum INTEGER NOT NULL
) STRICT;
INSERT INTO stock(item,units,minimum) VALUES ('Ink',12,5), ('Paper',8,2);
