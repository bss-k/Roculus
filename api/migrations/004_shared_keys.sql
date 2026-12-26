-- Shared keys: one ingest key and one read key can cover every game. game_id NULL means "all
-- games"; the request then says which game it is about (X-Roculus-Game, a universe ID).
-- Admin keys always belong to one game.
ALTER TABLE api_keys ALTER COLUMN game_id DROP NOT NULL;
ALTER TABLE api_keys ADD CONSTRAINT api_keys_shared_scope CHECK (game_id IS NOT NULL OR scope <> 'admin');
-- Rotating a shared key is audited too, without a game.
ALTER TABLE admin_audit ALTER COLUMN game_id DROP NOT NULL;

-- The game a refused request was about. It used to be read from the key, but a shared key has none.
ALTER TABLE rejected_requests ADD COLUMN game_id uuid REFERENCES games(id) ON DELETE CASCADE;
UPDATE rejected_requests r SET game_id = k.game_id FROM api_keys k WHERE k.id = r.api_key_id;
DROP INDEX rejected_key_time;
CREATE INDEX rejected_game_time ON rejected_requests (game_id, received_at DESC);
