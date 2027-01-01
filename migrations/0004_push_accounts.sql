ALTER TABLE push_schedules ADD COLUMN account_id TEXT REFERENCES "user"(id) ON DELETE CASCADE;
CREATE INDEX push_account ON push_schedules(account_id);
