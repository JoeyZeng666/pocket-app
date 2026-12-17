CREATE TABLE books (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, pages INTEGER NOT NULL CHECK(pages>0),
  current_page INTEGER DEFAULT 0 CHECK(current_page BETWEEN 0 AND pages),
  stars INTEGER CHECK(stars BETWEEN 1 AND 5)
) STRICT;
INSERT INTO books(title,pages,current_page) VALUES ('Wild Atlas',180,20), ('Ocean Maps',90,90);
