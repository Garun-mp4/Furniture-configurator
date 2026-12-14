-- Personal data and financial records have different lifetimes.
CREATE INDEX privacy_company ON privacy(company,created);
CREATE INDEX consent_subject ON consents(company,subject,created);
CREATE INDEX lead_expiry ON leads(deleted,updated);
CREATE INDEX link_expiry ON links(expires);
CREATE INDEX submission_lead ON submissions(company,json_extract(result,'$.number'));
CREATE INDEX challenge_expiry ON challenges(expires);
CREATE INDEX order_archive ON orders(status,updated);
CREATE INDEX metric_expiry ON metrics(hour);
ALTER TABLE jobs ADD COLUMN challenge TEXT;
CREATE INDEX job_challenge ON jobs(challenge);
CREATE TABLE data_totals (
 company TEXT NOT NULL, period INTEGER NOT NULL, kind TEXT NOT NULL, quantity INTEGER NOT NULL,
 PRIMARY KEY(company,period,kind)
) STRICT;
CREATE TABLE legal_holds (
 company TEXT PRIMARY KEY, created INTEGER NOT NULL, expires INTEGER NOT NULL, reason TEXT NOT NULL
) STRICT;
-- Only the maintenance task on the trusted server connection can expire old audit events.
DROP TRIGGER keep_audit;
CREATE TRIGGER keep_audit BEFORE DELETE ON audit WHEN OLD.created>=audit_cutoff()
BEGIN SELECT RAISE(ABORT,'immutable'); END;

CREATE TABLE retired_slugs (fingerprint TEXT PRIMARY KEY, created INTEGER NOT NULL) STRICT;
CREATE TABLE redactions (
 seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, company TEXT NOT NULL, subject TEXT NOT NULL, created INTEGER NOT NULL
) STRICT;
CREATE INDEX redactions_time ON redactions(created);
CREATE TABLE maintenance (name TEXT PRIMARY KEY, last INTEGER NOT NULL) STRICT;
