# Changelog

All notable changes to this project. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [2.0.0] - 2026-12-27

Games add themselves, detections have categories, and everyone signs in with their own account.
**Not a drop-in update:** the deploy needs two new settings, see Changed.

### Added
- Games add themselves: one shared ingest key works in every game, and a game appears in the menu, with its
  Roblox name, when its first server connects. No server commands, `.env` edits or restarts per game.
- Detection categories: remote exploit, movement hack, combat hack, other. Shown on
  every screen, with a filter on Violations. Behaviour checks no longer count as attacked remotes.
- Rules read as plain words on every screen ("Moved too fast", "Remote spam"). The codes games send are unchanged.
- `HOME_UPSTREAM`: show a site of your own at `LOGIN_DOMAIN`, linked from the dashboard's top bar.
- A login page at `LOGIN_DOMAIN` instead of the browser's pop-up, with an account per person and three
  permission levels: owner, admin and viewer. Owners manage people on the new People screen. The login in
  `.env` becomes the first owner. Sign-ins and account changes are recorded in `account_audit`.
- `reset-password` CLI, for an owner who forgets theirs.
- The game menu is our own drop-down, with full keyboard support.
- `roblox/Roculus.luau`: the one module a game requires, ready to turn into a Roblox package.

### Changed
- **The deploy needs `LOGIN_DOMAIN`**, a DNS name pointing at the server that is the parent of `DOMAIN`. Follow
  "Updating" in the [deploy guide](docs/deploy-oracle.md), in order.
- **The dashboard needs `ROCULUS_DASHBOARD_KEY`**, which replaces `OCULUS_READ_KEYS` / `OCULUS_READ_KEY`. Follow
  "Updating" in the [deploy guide](docs/deploy-oracle.md) to switch without downtime.
- Renamed from Oculus to Roculus everywhere people see it: the Roblox module is `RoculusClient.luau`, its
  default secret name is `RoculusApiKey`.
- The game menu is always shown, even with one game.

### Upgrading
- The API applies migrations `004`–`006` on start.
- Existing games, their keys and their data carry on. Stored `AntiCheat` events become movement detections.
- Keep the server's project folder name: Docker Compose names the database volume after it.
- The database and backup files keep the name `oculus`, so existing data and backups still work.
- A game that updates to `RoculusClient.luau` needs a `RoculusApiKey` secret, or its current secret's
  name passed as `secretName`.

## [1.0.0] - 2026-11-23

First release: ingest, dashboard, key management and a production deploy setup.

### Ingest API
- `POST /v1/events` accepts batches of up to 100 Remote-Guard violation events.
- Per-game API keys (stored only as SHA-256 hashes) in `ingest`, `read` and `admin` scopes.
- Per-key token-bucket rate limits, a 128 KB body cap, and strict Zod schemas that reject unknown fields.
- Every refused request is logged to `rejected_requests` with its reason, with a cap so floods can't fill the table.

### Dashboard
- Screens: Overview, Violations, Players, Remotes, and Ingestion & keys.
- 1h / 24h / 7d windows, player and remote drill-down drawers, and live polling.
- Several games on one deploy. Read keys stay on the server and never reach the browser.

### Key management
- Rotation with a grace period (0–168 h), during which the old and new keys both work.
- Revocation, plus an admin audit log of every rotate and revoke.
- The admin key is typed into the dashboard and kept in memory only.

### Roblox
- `OculusClient.luau`: a Remote-Guard sink that queues events and sends them in batches.
- Retries with exponential backoff and jitter, a capped queue, and UTF-8-safe truncation of every field.

### Deploy
- Docker Compose deploy with Caddy (automatic HTTPS, security headers, dashboard login).
- Nightly `pg_dump` backups with 7-day retention, plus `restore.sh` and the `smoke.mjs` end-to-end check.
- Guides: [Oracle Cloud deploy](docs/deploy-oracle.md) and [Roblox integration](docs/roblox-integration.md).

### Quality
- 213 API tests against a real Postgres database.
- CI runs lint, typecheck and tests, builds both images, and validates the Caddy, nginx and compose configs.

### Upgrading
- Fresh install: the API applies migrations `001`–`003` on start.

[2.0.0]: https://github.com/bss-k/Roculus/releases/tag/v2.0.0
[1.0.0]: https://github.com/bss-k/Roculus/releases/tag/v1.0.0
