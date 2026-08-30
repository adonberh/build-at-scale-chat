CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_by_instance_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS messages_room_time_idx
  ON messages(room_id, created_at, id);

INSERT INTO rooms (id, name) VALUES
  ('general', 'general'),
  ('backend', 'backend'),
  ('random', 'random')
ON CONFLICT (id) DO NOTHING;

