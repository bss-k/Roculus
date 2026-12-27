-- People who can sign in at pengo.cc, what each may do, and what was done to accounts.
CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username        text NOT NULL,
  password_hash   text NOT NULL, -- bcrypt
  role            text NOT NULL CHECK (role IN ('owner', 'admin', 'viewer')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at timestamptz
);
-- "Sam" and "sam" are the same person.
CREATE UNIQUE INDEX users_username ON users (lower(username));

-- Like API keys, only a hash of the cookie's token is stored: a database leak signs nobody in.
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- Names, not ids: the history has to outlive a removed account. actor NULL = done on the server.
CREATE TABLE account_audit (
  id     bigserial PRIMARY KEY,
  at     timestamptz NOT NULL DEFAULT now(),
  actor  text,
  action text NOT NULL CHECK (action IN
    ('sign_in', 'sign_in_failed', 'password_changed', 'person_added', 'role_changed', 'password_reset', 'person_removed')),
  target text NOT NULL,
  detail jsonb
);
