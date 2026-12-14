-- Published conditions are immutable. Negotiated changes wait for the authorised customer's decision.
ALTER TABLE companies ADD COLUMN proposed_policy INTEGER REFERENCES policies(id);
CREATE TRIGGER keep_policy BEFORE DELETE ON policies BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER immutable_policy BEFORE UPDATE ON policies BEGIN SELECT RAISE(ABORT,'immutable'); END;
