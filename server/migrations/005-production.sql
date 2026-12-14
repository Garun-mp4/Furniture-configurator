ALTER TABLE assets ADD COLUMN production TEXT;
CREATE INDEX production_files ON assets(production,company);
ALTER TABLE orders ADD COLUMN seq INTEGER NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN delivery TEXT;
ALTER TABLE orders ADD COLUMN link_id TEXT;
ALTER TABLE orders ADD COLUMN base INTEGER;
ALTER TABLE orders ADD COLUMN product TEXT;
ALTER TABLE orders ADD COLUMN publication INTEGER;
CREATE INDEX production_queue ON orders(company,status,updated);
CREATE TABLE order_history(
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, order_id TEXT NOT NULL, created INTEGER NOT NULL,
 actor TEXT NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL, price INTEGER, due INTEGER, version INTEGER
) STRICT;
CREATE INDEX order_events ON order_history(company,order_id);
CREATE TABLE deliveries(
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, order_id TEXT NOT NULL, created INTEGER NOT NULL,
 base INTEGER NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL, link TEXT, feedback TEXT
) STRICT;
CREATE INDEX versions_order ON deliveries(company,order_id);
CREATE TABLE catalogs(
 id INTEGER PRIMARY KEY, company TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL, revision INTEGER NOT NULL,
 snapshot TEXT NOT NULL, UNIQUE(company,revision)
) STRICT;
