-- Home choices and editable lists belong to the current household mode.
CREATE TABLE family_home (
  id INTEGER PRIMARY KEY,
  mode_id TEXT REFERENCES modes(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL
);
CREATE UNIQUE INDEX family_home_scope ON family_home(COALESCE(mode_id,''));

CREATE TABLE inline_results (
  message_id TEXT PRIMARY KEY REFERENCES ask_vaenyx_messages(id) ON DELETE CASCADE,
  result_id TEXT NOT NULL REFERENCES routine_gallery(id) ON DELETE CASCADE
);
CREATE INDEX inline_results_result ON inline_results(result_id);
