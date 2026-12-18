CREATE TABLE pack_counter (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  total INTEGER NOT NULL DEFAULT 0
);

INSERT INTO pack_counter (id, total) VALUES (1, 0);
