ALTER TABLE task_goals ADD COLUMN remind_at TEXT;
ALTER TABLE task_goals ADD COLUMN reminder_claimed INTEGER NOT NULL DEFAULT 0 CHECK (reminder_claimed IN (0,1));
CREATE INDEX goals_reminder_due ON task_goals(remind_at) WHERE archived = 0 AND reminder_claimed = 0;
CREATE TABLE activity_preferences (
  id INTEGER PRIMARY KEY,
  mode_id TEXT REFERENCES modes(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('paused','due','daily')),
  quiet_start TEXT NOT NULL,
  quiet_end TEXT NOT NULL,
  last_daily TEXT
);
CREATE UNIQUE INDEX activity_preferences_mode ON activity_preferences(COALESCE(mode_id,''));
CREATE TABLE routine_space_settings (
  thread_id TEXT PRIMARY KEY REFERENCES vaenyx_threads(id) ON DELETE CASCADE,
  layout TEXT NOT NULL CHECK (layout IN ('latest','journal','gallery')),
  dismissed TEXT
);
