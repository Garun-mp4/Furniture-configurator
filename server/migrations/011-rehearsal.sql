CREATE TABLE rehearsals(
 company TEXT PRIMARY KEY REFERENCES companies(id), actor TEXT NOT NULL, created INTEGER NOT NULL,
 step TEXT NOT NULL CHECK(step IN ('price','sent','opened')), payload TEXT NOT NULL
) STRICT;
