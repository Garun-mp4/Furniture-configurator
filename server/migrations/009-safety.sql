-- The host ceiling remains authoritative. The operator can reduce it, including to zero.
CREATE TABLE safety (
 id INTEGER PRIMARY KEY CHECK(id=1), sms_cap INTEGER CHECK(sms_cap>=0), changed INTEGER NOT NULL
) STRICT;
CREATE INDEX jobs_budget ON jobs(type,state,company);
CREATE INDEX metrics_traffic ON metrics(company,name,hour);
CREATE INDEX assets_state ON assets(state,created);
ALTER TABLE assets ADD COLUMN queued INTEGER NOT NULL DEFAULT 0;
UPDATE assets SET queued=created;
