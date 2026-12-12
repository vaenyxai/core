-- Task-scoped discovery checkpoints. An interrupted attempt is never
-- automatically replayed. Successful runs discard their temporary checkpoint.
ALTER TABLE tasks ADD COLUMN notify_on_change INTEGER NOT NULL DEFAULT 0
  CHECK (notify_on_change IN (0, 1));
ALTER TABLE task_runs ADD COLUMN discovery_json TEXT
  CHECK (discovery_json IS NULL OR (
    length(discovery_json) <= 32768 AND json_valid(discovery_json)
    AND json_type(discovery_json) = 'array'
    AND json_array_length(discovery_json) BETWEEN 1 AND 24
  ));
ALTER TABLE task_runs ADD COLUMN checkpoint_project TEXT;
ALTER TABLE task_runs ADD COLUMN checkpoint_mode TEXT;
ALTER TABLE task_runs ADD COLUMN resumed_from TEXT;
ALTER TABLE task_runs ADD COLUMN unchanged INTEGER NOT NULL DEFAULT 0
  CHECK (unchanged IN (0, 1));
