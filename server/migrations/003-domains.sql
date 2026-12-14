-- Two companies can obtain a challenge for the same host. Only fresh DNS proof binds it.
CREATE TABLE domain_requests (
 host TEXT NOT NULL, company TEXT NOT NULL REFERENCES companies(id), challenge TEXT NOT NULL,
 created INTEGER NOT NULL, checked INTEGER, error TEXT, checking INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(host,company)
) STRICT;
CREATE INDEX request_status ON domain_requests(checked,checking);
CREATE UNIQUE INDEX one_primary_domain ON domains(company) WHERE is_primary=1;
CREATE TABLE connections (
 company TEXT NOT NULL, origin TEXT NOT NULL, checked INTEGER NOT NULL,
 PRIMARY KEY(company,origin)
) STRICT;
