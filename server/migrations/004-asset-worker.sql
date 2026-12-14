ALTER TABLE assets ADD COLUMN progress INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assets ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assets ADD COLUMN lease INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assets ADD COLUMN worker TEXT;
ALTER TABLE assets ADD COLUMN adjustment TEXT;
CREATE INDEX asset_queue ON assets(state,lease,created);
CREATE INDEX asset_version ON assets(company,previous);
