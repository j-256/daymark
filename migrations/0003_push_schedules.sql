CREATE TABLE push_schedules (
  endpoint TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  next_at INTEGER NOT NULL,
  remaining TEXT NOT NULL
);
CREATE INDEX push_due ON push_schedules(next_at);
