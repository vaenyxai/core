-- The checklist belongs to the goal. Tasks remain independent: removing a
-- task drops its optional link without changing the goal or its past steps.
CREATE TABLE task_goals (
  id TEXT PRIMARY KEY NOT NULL,
  mode_id TEXT REFERENCES modes(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  due_date TEXT,
  steps_json TEXT NOT NULL CHECK (
    json_valid(steps_json) AND json_type(steps_json) = 'array'
    AND json_array_length(steps_json) BETWEEN 1 AND 30
  ),
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX task_goals_list ON task_goals(mode_id, archived, updated_at DESC);
CREATE INDEX task_goals_task ON task_goals(task_id) WHERE task_id IS NOT NULL;
