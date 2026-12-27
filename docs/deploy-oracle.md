# Deploying Roculus on an Oracle Cloud Always Free VM

This takes you from an empty Oracle Cloud account to Roculus running at `https://<your domain>`,
with game servers posting to `https://<your domain>/v1/events` and the dashboard behind a login.

Every command after "Install Docker" was run end to end on a local copy of this deploy
(`LOGIN_DOMAIN=example.localhost`, `DOMAIN=roculus.example.localhost`, Caddy's internal CA) before this guide was written. The Oracle-specific steps
(console, security list, iptables, DNS) can only be checked on a real VM: follow them, then test
from outside as described.

```
Internet ──► Caddy :80/:443 (TLS, security headers, body limit)
               ├─ login domain ──► the login page
               ├─ /v1/*        ──► api:3000   (game servers and API clients; API keys)
               └─ everything else ─ login ─► web:80 (nginx: dashboard, /dash proxies) ──► api:3000
             api ──► db (Postgres, localhost only) ◄── backup (nightly pg_dump into ./backups)
```

## 1. Create the VM

**Check the limits first.** Always Free allowances change, so read Oracle's
[Always Free Resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
page on the day you create the VM. When this guide was written (November 2026) it said, for the
Ampere A1 shape `VM.Standard.A1.Flex`:

- 2 OCPUs and 12 GB of memory in total, as one instance or two (1 OCPU each), in your **home region** only;
- 200 GB of block storage in total, boot volumes included (a boot volume is 50 GB by default);
- 10 TB of outbound data per month;
- idle instances "may be reclaimed": an instance counts as idle when, over 7 days, 95th-percentile
  CPU, network and (for A1) memory utilization are all under 20%. A lightly used Roculus can look
  idle, so keep copies of your backups off the VM (section 9).

If the page says something different, follow the page. Then, in the Oracle Cloud console:

1. **Compute → Instances → Create instance.**
2. **Image:** Canonical Ubuntu (the latest LTS). **Shape:** Ampere `VM.Standard.A1.Flex`, with the
   OCPUs and memory the page allows (one instance with all of it is simplest).
3. **Networking:** a public subnet, and assign a public IPv4 address.
4. **SSH keys:** upload your public key (or download the generated pair and keep the private key safe).
5. Create it. "Out of host capacity" means the region has no free A1 capacity right now; Oracle
   describes it as temporary, so try again later.

## 2. Open ports 80 and 443: two layers

Traffic has to pass **both** Oracle's network rules and the VM's own firewall.

**a) Security list (Oracle console).** Networking → Virtual cloud networks → your VCN → the
subnet's security list → **Add ingress rules**:

| Source CIDR | Protocol | Destination port | Why |
| --- | --- | --- | --- |
| `0.0.0.0/0` | TCP | 80 | Let's Encrypt's HTTP challenge, and redirects to HTTPS |
| `0.0.0.0/0` | TCP | 443 | HTTPS |
| `0.0.0.0/0` | UDP | 443 | HTTP/3 (optional) |

Leave SSH (22) as it is, or better, restrict its source to your own IP.

**b) The VM's iptables rules (the Oracle Ubuntu gotcha).** Oracle's Ubuntu images ship with
iptables rules that allow SSH and then **reject everything else**. A rule appended at the end
comes after that REJECT and never matches, so insert yours *above* it. SSH in, then:

```bash
sudo iptables -L INPUT -n --line-numbers      # find the line number of the REJECT rule
```

Say the REJECT rule is line 5. Insert the new rules at that position (they push it down):

```bash
sudo iptables -I INPUT 5 -p tcp --dport 80 -m state --state NEW -j ACCEPT
sudo iptables -I INPUT 5 -p tcp --dport 443 -m state --state NEW -j ACCEPT
sudo iptables -I INPUT 5 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save                # keep them after a reboot
sudo iptables -L INPUT -n --line-numbers      # the ACCEPTs must now be above the REJECT
```

You'll test both layers from outside in section 6.

## 3. Install Docker

Follow Docker's official guide for Ubuntu:
<https://docs.docker.com/engine/install/ubuntu/> ("Install using the apt repository"). It installs
Docker Engine and the Compose plugin; all images Roculus uses are published for ARM (aarch64).
Then let your user run docker without sudo, and log out and back in:

```bash
sudo usermod -aG docker $USER
```

Check: `docker compose version`.

## 4. Point a DNS name at the VM

At your DNS provider, add an **A record** for the name you'll use (e.g. `roculus.example.com`)
pointing at the VM's public IP. Caddy can only get a certificate once this resolves. Check from
your own computer:

```bash
dig +short roculus.example.com
```

Add a second A record, to the same IP, for its parent name (`example.com`): that is where the login page
lives. Point other subdomains of it only at servers you trust: they receive the login cookie too.

If you ever recreate the VM, its public IP changes: update both records.

## 5. Configure

```bash
git clone <your repo URL> roculus && cd roculus
cp .env.example .env
```

Fill in `.env` (it's git-ignored; never commit it):

| Variable | What to put |
| --- | --- |
| `POSTGRES_PASSWORD` | a long random value: `openssl rand -hex 24` |
| `DOMAIN` | the dashboard's DNS name from step 4: `roculus.example.com` |
| `LOGIN_DOMAIN` | the login page's DNS name, its parent: `example.com` |
| `DASHBOARD_USER` | your username, for the first account (letters, digits, `.`, `_`, `-`) |
| `DASHBOARD_PASSWORD_HASH` | a bcrypt hash of your password, **in single quotes** (see below) |
| `ROCULUS_DASHBOARD_KEY` | leave empty for now: created in step 6 |
| `BACKUP_HOUR_UTC`, `BACKUP_KEEP_DAYS` | optional; default 3 (03:00 UTC) and 7 |

Make the password hash (it asks for the password twice, without echoing it):

```bash
docker run --rm -it caddy:2-alpine caddy hash-password
```

Paste the output into `.env` **between single quotes**:
`DASHBOARD_PASSWORD_HASH='$2a$14$...'`. Without them, compose reads each `$...` as a variable and
the hash is mangled; the API then can't make the first account and logs why.

These two only create the first account, an **owner**. After that, add people and change passwords in the
dashboard. Forgot yours? `docker compose --profile deploy exec api node dist/bin/reset-password.js <username>`.

## 6. First boot

```bash
docker compose --profile deploy up -d --build
```

The first time, this builds the images, starts Postgres and the API (which applies the database
migrations), and then stops with **"dependency failed to start: container …-web-1 is unhealthy"**.
That is expected: the dashboard refuses to start without a read key, and Caddy waits for the
dashboard. Create the two shared keys now (each is printed **once**; only its hash is stored):

```bash
docker compose --profile deploy exec api node dist/bin/create-key.js --all-games --scope read
docker compose --profile deploy exec api node dist/bin/create-key.js --all-games --scope ingest
```

- **read**: the dashboard's own key. Put it in `.env` as `ROCULUS_DASHBOARD_KEY=<key>`.
- **ingest**: goes into every game's Roblox secrets ([roblox-integration.md](roblox-integration.md)).
  Keep it in your password manager: you paste it once per game.

Then start everything again:

```bash
docker compose --profile deploy up -d
docker compose --profile deploy ps
```

All of `db`, `api`, `web` should show `(healthy)`, and `caddy` and `backup` `Up`. Caddy gets the
certificate within a minute or so; `docker compose --profile deploy logs caddy` shows progress.

**Test from outside** (your own computer), which also proves the two firewall layers are open:

```bash
curl -I http://roculus.example.com/            # expect 308, redirecting to https://
curl -I https://example.com/                   # expect 200: the login page
curl -I https://roculus.example.com/v1/games   # expect 401: the API wants a key
```

Then run the smoke test. It needs Node 20+; on the VM itself, run it in a container:

```bash
docker run --rm -v "$PWD/scripts:/scripts:ro" \
  -e BASE_URL=https://roculus.example.com -e ROCULUS_INGEST_KEY=<ingest key> -e ROCULUS_READ_KEY=<read key> -e ROCULUS_GAME=<universe id> \
  node:22-alpine node /scripts/smoke.mjs
```

It posts one test event (remote `RoculusSmokeTest`, player `RoculusSmoke`, shadow mode), reads it
back, checks that a made-up key is refused and that Caddy's security headers are present, and
exits non-zero if anything fails. The test event stays visible on the dashboard. Finally, open
`https://example.com/` in a browser and sign in.

### More than one game

Nothing to do on the server. A game appears in the menu when one of its servers first connects with
the shared ingest key (reload the dashboard to see it): [roblox-integration.md](roblox-integration.md).

A new game takes its name from Roblox. To choose another one, or to give a game its own admin key:
`docker compose --profile deploy exec api node dist/bin/create-key.js --game "Name" --universe <universeId> --scope admin`.

### Your own home site

`LOGIN_DOMAIN` shows the login page. To show a site of your own there instead, run it as a container on this
project's compose network (`docker network ls`: the folder's name plus `_default`) and set
`HOME_UPSTREAM=<container>:<port>` in `.env`, then `docker compose --profile deploy up -d`. It gets every
request except `/auth/*`. It needs its own sign-in form at `/login`, which posts `{"username", "password"}` as JSON
to `/auth/login` and then opens the `dashboardUrl` it gets back.

### Changing the domain

`DOMAIN` can list several names, so game servers can keep using the old one while you switch:

1. Add an A record for the new name (section 4) and wait until `dig +short <new name>` shows the VM's IP.
2. In `.env`: `DOMAIN="new.example.com, old.example.com"`, then
   `docker compose --profile deploy up -d caddy`. Both names now work, each with its own certificate.
3. In each game, change the secret's **Domain** and the client's `url` to the new name, publish, and
   restart the servers.
4. Once the Ingestion screen shows only restarted servers, set `DOMAIN` to the new name alone and
   run the command from step 2 again.

## 7. Updating

```bash
git pull
docker compose --profile deploy up -d --build
```

The API applies any new migrations when it starts.

**From a version with the browser's login pop-up:** before the commands above, add an A record for the login
domain (section 4), wait until `dig +short example.com` shows the VM's IP, and add `LOGIN_DOMAIN=example.com` to
`.env`. Your username and password stay the same: they become the first account.

**From a version that used `OCULUS_READ_KEYS` (1.0.0) or `ROCULUS_READ_KEYS`:** the dashboard now needs `ROCULUS_DASHBOARD_KEY`. Update
the API first, so the dashboard never goes down:

```bash
git pull
docker compose --profile deploy up -d --build api
docker compose --profile deploy exec api node dist/bin/create-key.js --all-games --scope read
```

Put that key in `.env` as `ROCULUS_DASHBOARD_KEY=<key>`, delete the old read-keys line (any of its
names), and run `docker compose --profile deploy up -d --build`. Existing games, their data and
their ingest keys carry on as they are.

## 8. Keys

**Shared keys** are replaced on the server. `--grace-hours` keeps the old one working while you switch:

```bash
docker compose --profile deploy exec api node dist/bin/create-key.js --all-games --scope ingest --grace-hours 168
```

- **Ingest:** update the secret in every game within the grace period; running servers use the new one
  after they restart.
- **Dashboard (`--scope read`):** put the new key in `.env`, then `docker compose --profile deploy up -d web`.

**A game's own keys**, if it has any: dashboard → **Ingestion & keys → Keys**, unlock with that game's
admin key, then rotate (with a grace period) or revoke (immediate). Admin keys are only replaced
with `create-key ... --scope admin`, and the old one stops at once.

Every rotation and revocation of a game's own keys is in the dashboard's audit log; shared-key ones are
only in the `admin_audit` table.

## 9. Backups and restore

The `backup` service runs `pg_dump -Fc` every night at `BACKUP_HOUR_UTC` (03:00 UTC by default)
into `./backups`, and deletes dumps older than `BACKUP_KEEP_DAYS` (7) after each successful dump,
so a failing backup never deletes the last good ones. `-Fc` is Postgres's "custom" format:
compressed, and `pg_restore` can restore all of it or only some tables. The files are readable
by root only (they contain every event and key hash).

```bash
docker compose --profile deploy logs backup             # "backup ok: oculus-2026-...dump (…)"
docker compose --profile deploy run --rm backup now     # take one now (e.g. before an upgrade)
sudo ls -l backups/
```

**Keep copies off the VM.** A dump on the VM is lost with the VM. For example, from your computer:

```bash
ssh ubuntu@<vm ip> 'sudo cat roculus/backups/oculus-2026-11-21T030000Z.dump' > oculus-2026-11-21.dump
```

### Restore drill (do this once now, and after big changes)

```bash
scripts/restore.sh oculus-2026-11-21T030000Z.dump        # into a NEW database, oculus_restore
```

It refuses to touch the live `oculus` database or an existing database, restores with
`--exit-on-error`, and prints row counts per table. Compare them with the live database:

```bash
docker compose exec db psql -U oculus -c "SELECT count(*) FROM events"
```

Then remove the copy: `docker compose exec db dropdb -U oculus oculus_restore`.

### Recovering from a backup

1. `scripts/restore.sh <dump>` (restores into `oculus_restore`) and check the counts.
2. Swap the databases (API and dashboard stopped, so nothing is connected):

   ```bash
   docker compose --profile deploy stop api web
   docker compose exec db psql -U oculus -d postgres \
     -c "ALTER DATABASE oculus RENAME TO oculus_before_restore" \
     -c "ALTER DATABASE oculus_restore RENAME TO oculus"
   docker compose --profile deploy start api web
   ```

3. Run the smoke test. Once you're sure, drop `oculus_before_restore`.

## 10. Moving to another host

1. A day before, lower the DNS record's TTL (e.g. to 300 seconds) so the switch takes effect quickly.
2. Set up the new host with sections 2–5, copying `.env` from the old one, and start only Postgres:
   `docker compose up -d db`.
3. On the old host, stop accepting events and take a final dump:

   ```bash
   docker compose --profile deploy stop api
   docker compose --profile deploy run --rm backup now
   ```

   While the API is down, game servers retry and then drop events (their queue holds 1,000), so
   keep this window short.
4. Copy that dump into `roculus/backups/` on the new host (`mkdir -p backups` first), then:
   `scripts/restore.sh <dump>` and the database swap from section 9 (step 2, without the stop/start).
5. `docker compose --profile deploy up -d --build` on the new host.
6. Change the DNS A record to the new IP. Caddy on the new host gets its own certificate once the
   name resolves to it. Run the smoke test against the domain.
7. When the smoke test passes, shut the old host down.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `curl` to the domain times out | a firewall layer: security list ingress (2a) or iptables order (2b) |
| Caddy logs certificate errors | DNS not pointing at this VM yet, or port 80 blocked |
| `caddy` keeps restarting | `docker compose --profile deploy logs caddy`: a missing `LOGIN_DOMAIN` or `DOMAIN`, or a `DOMAIN` that isn't a subdomain of `LOGIN_DOMAIN` |
| Your login doesn't work after a first install | `docker compose --profile deploy logs api`: the hash isn't in single quotes, so no account was made |
| `web` keeps restarting | `docker compose --profile deploy logs web` says why: `ROCULUS_DASHBOARD_KEY` is missing or malformed (section 6) |
| Dashboard loads but shows "Can't reach the API" | the read key in `.env` was revoked or expired: put the current one in and `up -d web` |
| "Couldn't load the list of games" | `ROCULUS_DASHBOARD_KEY` is mistyped, expired, or a single game's key: create a new one with `--all-games --scope read` (section 8) |
| Keys screen says the admin key "is for" another game | pick that game in the header menu first, or use the admin key of the game on screen |
| Game servers' events don't arrive | the Ingestion & keys screen: refusals by reason, and which servers are sending |
