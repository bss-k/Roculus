#!/bin/sh
# Caddy container entrypoint: check the settings from .env, then start Caddy. Caddy would also
# fail on bad values, but with a less obvious message.
set -eu

fail() {
  echo "$1 (see .env.example)" >&2
  exit 1
}

[ -n "${DOMAIN:-}" ] || fail "DOMAIN is not set: put the DNS name that points at this server in .env"
# The name goes into the Caddyfile as-is, so keep it to characters that can't break the syntax.
case "${LOGIN_DOMAIN:-}" in
  "" | *[!A-Za-z0-9.-]*) fail "LOGIN_DOMAIN must be set to one DNS name, the parent of DOMAIN: example.com for roculus.example.com" ;;
esac
# The login cookie only reaches subdomains of LOGIN_DOMAIN: anywhere else, signing in would loop.
for name in $(echo "$DOMAIN" | tr ',' ' '); do
  case "$name" in
    *."$LOGIN_DOMAIN") ;;
    *) fail "DOMAIN has $name, which isn't a subdomain of LOGIN_DOMAIN ($LOGIN_DOMAIN)" ;;
  esac
done

# What LOGIN_DOMAIN shows: one of the two snippets in the Caddyfile.
case "${HOME_UPSTREAM:-}" in
  "") export LOGIN_DOMAIN_SITE=login_page ;;
  *[!A-Za-z0-9.:_-]*) fail "HOME_UPSTREAM must be one container name and port, like home:8080" ;;
  *) export LOGIN_DOMAIN_SITE=home_site ;;
esac

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
