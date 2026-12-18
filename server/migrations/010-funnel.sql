-- Version zero stays outside comparisons, including events from pre-migration clients.
ALTER TABLE events ADD COLUMN experiment INTEGER NOT NULL DEFAULT 0;
ALTER TABLE events ADD COLUMN actual TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN fallback TEXT NOT NULL DEFAULT '';
CREATE TABLE operating_costs (
 company TEXT NOT NULL REFERENCES companies(id), id TEXT NOT NULL, created INTEGER NOT NULL,
 setup INTEGER NOT NULL, support INTEGER NOT NULL, PRIMARY KEY(company,id)
) STRICT;
