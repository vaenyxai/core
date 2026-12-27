-- A receipt, never the clip itself. Used for retry safety and history.
ALTER TABLE ask_vaenyx_messages ADD COLUMN clip_hash TEXT;
ALTER TABLE ask_vaenyx_messages ADD COLUMN clip_kind TEXT;
