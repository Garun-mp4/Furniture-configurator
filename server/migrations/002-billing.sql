-- Each revocation supersedes all previously initiated saved-method operations.
ALTER TABLE companies ADD COLUMN auth_generation INTEGER NOT NULL DEFAULT 0;
ALTER TABLE companies ADD COLUMN billing_zone TEXT;
ALTER TABLE payments ADD COLUMN request TEXT;
ALTER TABLE payments ADD COLUMN receipt TEXT;
ALTER TABLE payments ADD COLUMN next_check INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN lease INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN problem TEXT;
ALTER TABLE payments ADD COLUMN revoked_at INTEGER;
CREATE UNIQUE INDEX payment_request ON payments(company,request);
CREATE UNIQUE INDEX one_service_payment ON payments(order_id) WHERE order_id IS NOT NULL AND state IN ('creating','pending','review','succeeded');
CREATE INDEX payments_due ON payments(state,next_check);
CREATE INDEX events_payment ON payment_events(payment,created);
ALTER TABLE refunds ADD COLUMN request TEXT;
ALTER TABLE refunds ADD COLUMN next_check INTEGER NOT NULL DEFAULT 0;
ALTER TABLE refunds ADD COLUMN lease INTEGER NOT NULL DEFAULT 0;
ALTER TABLE refunds ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE refunds ADD COLUMN confirmed INTEGER;
ALTER TABLE refunds ADD COLUMN receipt TEXT;
ALTER TABLE refunds ADD COLUMN problem TEXT;
CREATE UNIQUE INDEX refund_request ON refunds(company,request);
CREATE UNIQUE INDEX one_refund ON refunds(payment) WHERE state IN ('creating','pending','review');
CREATE TABLE bank_references (
 reference TEXT PRIMARY KEY, kind TEXT NOT NULL, object TEXT NOT NULL UNIQUE,
 received INTEGER NOT NULL, amount INTEGER NOT NULL, created INTEGER NOT NULL
) STRICT;
CREATE TABLE renewal_notices (
 company TEXT NOT NULL, period_end INTEGER NOT NULL, generation INTEGER NOT NULL,
 kind TEXT NOT NULL, created INTEGER NOT NULL, mail TEXT,
 PRIMARY KEY(company,period_end,generation,kind)
) STRICT;
CREATE TABLE bindings (
 id TEXT PRIMARY KEY,company TEXT NOT NULL,provider TEXT NOT NULL,shop TEXT NOT NULL,
 generation INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,
 state TEXT NOT NULL,external TEXT UNIQUE,url TEXT,attempts INTEGER NOT NULL DEFAULT 0,
 next_check INTEGER NOT NULL DEFAULT 0,lease INTEGER NOT NULL DEFAULT 0,problem TEXT
) STRICT;
CREATE UNIQUE INDEX one_binding ON bindings(company) WHERE state IN ('pending','creating');
CREATE TABLE financial_documents (
 id TEXT PRIMARY KEY,company TEXT NOT NULL,payment TEXT NOT NULL,kind TEXT NOT NULL,
 name TEXT NOT NULL,body BLOB NOT NULL,created INTEGER NOT NULL, FOREIGN KEY(payment) REFERENCES payments(id)
) STRICT;
-- Local test double. No production path writes or reads simulated outcomes.
CREATE TABLE simulation (
 id TEXT PRIMARY KEY, external TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, body TEXT NOT NULL
) STRICT;
