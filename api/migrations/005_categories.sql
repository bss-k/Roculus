-- What kind of cheating an event points to. Behaviour checks (moving too far, impossible hits)
-- aren't remote calls, so `remote` is only required for the "remote" category.
ALTER TABLE events ADD COLUMN category text NOT NULL DEFAULT 'remote'
  CHECK (category IN ('remote', 'movement', 'combat', 'other'));
ALTER TABLE events ALTER COLUMN remote DROP NOT NULL;

-- Before categories, movement checks were sent as a made-up remote called "AntiCheat".
UPDATE events SET category = 'movement', remote = NULL WHERE remote = 'AntiCheat';

ALTER TABLE events ADD CONSTRAINT events_remote_named CHECK (category <> 'remote' OR remote IS NOT NULL);
CREATE INDEX events_game_category ON events (game_id, category, occurred_at DESC, id DESC);
