-- Timestamps in UTC milliseconds. Subscription prices are integer kopecks.
CREATE TABLE users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
 email_ok INTEGER NOT NULL DEFAULT 0, phone TEXT, phone_key TEXT,
 created INTEGER NOT NULL, changed INTEGER NOT NULL
) STRICT;
CREATE INDEX user_phone ON users(phone_key);
CREATE TABLE operator (
 id INTEGER PRIMARY KEY CHECK(id=1), login TEXT NOT NULL, password TEXT NOT NULL,
 secret TEXT NOT NULL, recovery TEXT NOT NULL, last_step INTEGER NOT NULL DEFAULT -1
) STRICT;
CREATE TABLE sessions (
 id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
 realm TEXT NOT NULL CHECK(realm IN ('business','operator')), created INTEGER NOT NULL,
 last_seen INTEGER NOT NULL, expires INTEGER NOT NULL, verified INTEGER NOT NULL DEFAULT 0, agent TEXT NOT NULL
) STRICT;
CREATE INDEX session_owner ON sessions(realm,user_id);
CREATE TABLE policies (
 id INTEGER PRIMARY KEY, created INTEGER NOT NULL, settings TEXT NOT NULL, reason TEXT NOT NULL
) STRICT;
CREATE TABLE companies (
 id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL,
 updated INTEGER NOT NULL, draft TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 published INTEGER, policy INTEGER NOT NULL REFERENCES policies(id),
 accepted INTEGER NOT NULL, bonus INTEGER NOT NULL DEFAULT 0,
 blocked INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0,
 review TEXT NOT NULL DEFAULT 'new', theme TEXT NOT NULL DEFAULT 'forma',
 paid_until INTEGER NOT NULL DEFAULT 0, anchor INTEGER, grace_until INTEGER NOT NULL DEFAULT 0,
 paid_once INTEGER NOT NULL DEFAULT 0, auto INTEGER NOT NULL DEFAULT 0, method TEXT,
 auto_amount INTEGER, auto_policy INTEGER, discount INTEGER NOT NULL DEFAULT 0,
 billing TEXT, deleted INTEGER, integrations TEXT
) STRICT;
CREATE TABLE identities (
 fingerprint TEXT NOT NULL, company TEXT NOT NULL REFERENCES companies(id), kind TEXT NOT NULL,
 created INTEGER NOT NULL, PRIMARY KEY(fingerprint,company)
) STRICT;
CREATE TABLE members (
 company TEXT NOT NULL REFERENCES companies(id), user_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK(role IN ('owner','editor','manager')), joined INTEGER NOT NULL,
 PRIMARY KEY(company,user_id)
) STRICT;
CREATE UNIQUE INDEX one_owner ON members(company) WHERE role='owner';
CREATE INDEX memberships ON members(user_id);
CREATE TABLE invites (
 id TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES companies(id), email TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('editor','manager')), token TEXT UNIQUE NOT NULL,
 expires INTEGER NOT NULL, used INTEGER, revoked INTEGER
) STRICT;
CREATE TABLE releases (
 id INTEGER PRIMARY KEY, company TEXT NOT NULL REFERENCES companies(id), created INTEGER NOT NULL,
 actor TEXT NOT NULL, snapshot TEXT NOT NULL, source INTEGER
) STRICT;
CREATE INDEX release_history ON releases(company,created);
CREATE TABLE domains (
 host TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES companies(id), challenge TEXT NOT NULL,
 verified INTEGER, tls INTEGER, checked INTEGER, is_primary INTEGER NOT NULL DEFAULT 0,
 error TEXT, created INTEGER NOT NULL
) STRICT;
CREATE TABLE challenges (
 id TEXT PRIMARY KEY, purpose TEXT NOT NULL, tenant TEXT NOT NULL, subject TEXT NOT NULL,
 address_key TEXT NOT NULL, address TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL,
 expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, verified INTEGER, used INTEGER,
 proof TEXT UNIQUE, context TEXT NOT NULL
) STRICT;
CREATE INDEX challenge_scope ON challenges(purpose,tenant,subject,address_key);
CREATE TABLE limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;
CREATE TABLE jobs (
 id TEXT PRIMARY KEY, company TEXT, type TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL,
 created INTEGER NOT NULL, due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
 last_error TEXT, done INTEGER, dedup TEXT UNIQUE, lease TEXT
) STRICT;
CREATE INDEX jobs_due ON jobs(state,due);
CREATE TABLE inbox (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
CREATE TABLE notices (
 id TEXT PRIMARY KEY, company TEXT, title TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL,
 owner_only INTEGER NOT NULL DEFAULT 0, link TEXT, seen INTEGER
) STRICT;
CREATE TABLE audit (
 id INTEGER PRIMARY KEY, company TEXT, actor TEXT NOT NULL, action TEXT NOT NULL,
 object TEXT NOT NULL, reason TEXT NOT NULL, changes TEXT NOT NULL, created INTEGER NOT NULL
) STRICT;
CREATE INDEX audit_company ON audit(company,created);
CREATE TRIGGER immutable_audit BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER keep_audit BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TABLE consents (
 id INTEGER PRIMARY KEY, company TEXT, subject TEXT NOT NULL, purpose TEXT NOT NULL,
 version TEXT NOT NULL, decision INTEGER NOT NULL, created INTEGER NOT NULL, details TEXT NOT NULL
) STRICT;
CREATE TABLE leads (
 id TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES companies(id), contact_key TEXT NOT NULL,
 contact TEXT, city TEXT NOT NULL, source TEXT NOT NULL, campaign TEXT NOT NULL,
 stage TEXT NOT NULL DEFAULT 'new', manager TEXT, next_at INTEGER, refusal TEXT,
 created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER, trial INTEGER NOT NULL,
 zone_version INTEGER NOT NULL, policy INTEGER NOT NULL, verified INTEGER NOT NULL,
 detail TEXT NOT NULL DEFAULT '{}', UNIQUE(company,id)
) STRICT;
CREATE INDEX leads_company ON leads(company,contact_key,created);
CREATE TABLE projects (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, lead TEXT NOT NULL, created INTEGER NOT NULL,
 release INTEGER NOT NULL REFERENCES releases(id), project TEXT NOT NULL, quote TEXT NOT NULL,
 author TEXT NOT NULL, FOREIGN KEY(company,lead) REFERENCES leads(company,id)
) STRICT;
CREATE INDEX lead_projects ON projects(company,lead);
CREATE TABLE submissions (
 company TEXT NOT NULL, request TEXT NOT NULL, digest TEXT NOT NULL, result TEXT NOT NULL,
 created INTEGER NOT NULL, PRIMARY KEY(company,request)
) STRICT;
CREATE TABLE quota (
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, lead TEXT NOT NULL, contact_key TEXT NOT NULL,
 delta INTEGER NOT NULL CHECK(delta IN(-1,1)), reason TEXT NOT NULL, created INTEGER NOT NULL,
 UNIQUE(company,contact_key,delta), UNIQUE(company,lead,delta),
 FOREIGN KEY(company,lead) REFERENCES leads(company,id)
) STRICT;
CREATE TABLE disputes (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, lead TEXT NOT NULL, category TEXT NOT NULL,
 comment TEXT NOT NULL, created INTEGER NOT NULL, resolved INTEGER, decision TEXT, reason TEXT,
 UNIQUE(company,lead), FOREIGN KEY(company,lead) REFERENCES leads(company,id)
) STRICT;
CREATE TABLE activity (
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, lead TEXT NOT NULL, actor TEXT NOT NULL,
 type TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL,
 FOREIGN KEY(company,lead) REFERENCES leads(company,id)
) STRICT;
CREATE TABLE links (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL, target TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER
) STRICT;
CREATE TABLE events (
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL,
 session TEXT NOT NULL, project TEXT NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL,
 product TEXT NOT NULL, variant TEXT NOT NULL, reason TEXT NOT NULL, uniq TEXT UNIQUE
) STRICT;
CREATE INDEX event_report ON events(company,created);
CREATE TABLE orders (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, type TEXT NOT NULL, brief TEXT NOT NULL, files TEXT NOT NULL,
 status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, price INTEGER, due INTEGER,
 feedback TEXT NOT NULL DEFAULT '', preview TEXT, approved INTEGER
) STRICT;
CREATE TABLE private_notes (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, created INTEGER NOT NULL, body TEXT NOT NULL,
 due INTEGER, done INTEGER
) STRICT;
CREATE TABLE support (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, session TEXT NOT NULL, purpose TEXT NOT NULL,
 basis TEXT NOT NULL, scope TEXT NOT NULL, expires INTEGER NOT NULL
) STRICT;
CREATE TABLE privacy (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, details TEXT,
 created INTEGER NOT NULL, resolved INTEGER
) STRICT;
CREATE TABLE payments (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, policy INTEGER NOT NULL, type TEXT NOT NULL,
 provider TEXT NOT NULL, external TEXT UNIQUE, state TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
 currency TEXT NOT NULL DEFAULT 'RUB', created INTEGER NOT NULL, updated INTEGER NOT NULL,
 expires INTEGER NOT NULL, url TEXT, confirmed INTEGER, period_start INTEGER, period_end INTEGER,
 auto INTEGER NOT NULL, consent INTEGER NOT NULL, details TEXT NOT NULL, review TEXT,
 reference TEXT UNIQUE, order_id TEXT, reminded INTEGER, method TEXT
) STRICT;
CREATE INDEX payment_history ON payments(company,created);
CREATE UNIQUE INDEX one_pending ON payments(company) WHERE order_id IS NULL AND state IN ('creating','pending','review');
CREATE TABLE refunds (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, payment TEXT NOT NULL REFERENCES payments(id),
 amount INTEGER NOT NULL CHECK(amount>0), reason TEXT NOT NULL, state TEXT NOT NULL, external TEXT UNIQUE,
 created INTEGER NOT NULL, updated INTEGER NOT NULL, revoke INTEGER NOT NULL
) STRICT;
CREATE TABLE payment_events (
 id INTEGER PRIMARY KEY, payment TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, reason TEXT NOT NULL
) STRICT;
CREATE TABLE assets (
 id TEXT PRIMARY KEY, company TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
 created INTEGER NOT NULL, state TEXT NOT NULL, bytes INTEGER NOT NULL, meta TEXT NOT NULL, error TEXT,
 previous TEXT, archived INTEGER, confirmed INTEGER, source BLOB, web BLOB, poster BLOB, thumb BLOB, plan BLOB
) STRICT;
CREATE INDEX asset_owner ON assets(company,created);
CREATE TABLE metrics (
 hour INTEGER NOT NULL, company TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL,
 failures INTEGER NOT NULL, total INTEGER NOT NULL, maximum INTEGER NOT NULL, PRIMARY KEY(hour,company,name)
) STRICT;
