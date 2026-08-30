ALTER TABLE rooms ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT '';

INSERT INTO rooms (id, name, purpose) VALUES
  ('lobby', 'lobby', 'Arrival and introductions.'),
  ('general', 'general', 'Workshop conversation.'),
  ('build-help', 'build-help', 'Help with implementation problems.'),
  ('load-testing', 'load-testing', 'Share load-test results and system behaviour.'),
  ('agents', 'agents', 'Reserved for the optional agent extension.')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, purpose = EXCLUDED.purpose;

UPDATE messages SET room_id = 'lobby' WHERE room_id = 'random';
UPDATE messages SET room_id = 'build-help' WHERE room_id = 'backend';
DELETE FROM rooms WHERE id IN ('random', 'backend');

