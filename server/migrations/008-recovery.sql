-- A restored copy stays offline until a separate reviewed activation.
CREATE TABLE vault (id INTEGER PRIMARY KEY CHECK(id=1), instance TEXT NOT NULL, branch TEXT NOT NULL) STRICT;
INSERT INTO vault VALUES(1,lower(hex(randomblob(16))),lower(hex(randomblob(16))));
CREATE TABLE recovery_guard (
 id INTEGER PRIMARY KEY CHECK(id=1), snapshot INTEGER NOT NULL, restored INTEGER NOT NULL, through INTEGER NOT NULL,
 marker TEXT NOT NULL, report TEXT NOT NULL
) STRICT;
CREATE TABLE backup_history (
 id TEXT PRIMARY KEY, created INTEGER NOT NULL, finished INTEGER, bytes INTEGER, status TEXT NOT NULL, journal INTEGER
) STRICT;
CREATE TABLE recovery_review (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, company TEXT NOT NULL, subject TEXT NOT NULL, created INTEGER NOT NULL, resolved INTEGER
) STRICT;
CREATE INDEX review_subject ON recovery_review(subject,company);
CREATE INDEX journal_order ON redactions(seq,created);
