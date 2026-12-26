#!/bin/sh
# Runs at container start, before nginx renders its config (the image's /docker-entrypoint.d/).
# Stops the container with a message rather than starting a dashboard that can't load anything.
# Not in docker-compose.yml: compose checks required variables for every service, which would
# make `docker compose up -d db` need a .env too.
set -eu

# Same shape the API accepts (api/src/lib/keys.ts parseBearer), so nothing odd lands in the config.
if ! printf '%s\n' "${ROCULUS_DASHBOARD_KEY:-}" | grep -Eq '^[A-Za-z0-9_-]{16,128}$'; then
  echo "roculus: ROCULUS_DASHBOARD_KEY is missing or malformed in .env. Create one with:" >&2
  echo "roculus:   docker compose --profile deploy exec api node dist/bin/create-key.js --all-games --scope read" >&2
  exit 1
fi
