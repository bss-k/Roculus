# Connecting a Roblox game

Adding a game needs nothing on the server: no commands, no `.env`, no restart. You need a deployed
Roculus ([deploy-oracle.md](deploy-oracle.md)) and its **shared ingest key** (`create-key --all-games --scope ingest`).

## Once: make the Roblox package

1. In Studio, add `roblox/Roculus.luau` as a ModuleScript named `Roculus`, with `roblox/RoculusClient.luau`
   inside it as a ModuleScript named `RoculusClient`.
2. Set `INGEST_URL` in `Roculus` to `https://<your Roculus host>/v1/events`.
3. Right-click `Roculus` → **Convert to Package**. Turn on **AutoUpdate** on its PackageLink to have every game
   pick up new versions.

## For each game

1. **Insert the package** into **ServerScriptService**.
2. **Allow HTTP requests:** File → Experience Settings → Security.
3. **Add the secret:** [Creator Dashboard](https://create.roblox.com/dashboard/creations) → the game → **Secrets →
   Create Secret**. Name `RoculusApiKey`, secret: the shared ingest key, domain: your Roculus host exactly
   (no `https://`; avoid `*`). You need to own the experience (or its group).
4. **Report detections** from a server script, then publish:

```lua
local ServerScriptService = game:GetService("ServerScriptService")
local Roculus = require(ServerScriptService.Roculus)

-- Behaviour your anti-cheat measured (category: "movement", "combat" or "other"):
Roculus:Report(player, {
	Category = "movement",
	Rule = "MovedTooFar",
	Detail = "moved 80 studs, allowed 28",
	Mode = "shadow", -- "enforce" if the game stopped it
})

-- Every Remote-Guard violation (category "remote"):
Guard.logger:addSink(Roculus:Sink())
```

The game appears in the dashboard's menu once a live server has required the module, even before the
first detection. No anti-cheat yet? A server Script with just the `require` line is enough to connect it.

Events are sent in batches every 5 seconds. If the API is down or rate-limits the server, the client
retries with backoff; it never blocks or errors the game. If the secret can't be loaded, the client
turns itself off and warns once: `[Roculus] disabled: could not load API key secret (...)`.

The key is only ever put in the `Authorization` header: Roblox secrets can't be read as text, and
players' devices never see them. It is read **once**, so a running server keeps the key it started with.

## Testing in Studio

**Use a separate test game in Roculus,** so play-test events don't mix with live data:

```bash
docker compose --profile deploy exec api node dist/bin/create-key.js --game "My Game (test)" --universe <a different id> --scope ingest
```

(The universe id only has to be unique in Roculus; any number you don't use for a real game works.)
The test game then appears in the dashboard's game menu. (With its own key, a game is always the one the
key was made for, whichever place the key is used in.)

Studio has its own **local secrets**: **File → Experience Settings → Security → Local Secrets**.
Add `RoculusApiKey` there with the test key, following the form Studio shows. Roblox's secrets
documentation also says that secrets fail with "Can't find secret with given key" in plain local
play tests and work on live servers and in collaborative testing. If you see that error (or the
`[Roculus] disabled` warning), use **Team Test**, or a private server of a published test place
with the secret set in Creator Hub. Don't paste the key into a script instead: scripts are saved
in the place file.

### Play-test plan

With the test game's dashboard open:

1. **Start a test server** (Team Test or a private server) and join with one player.
   On the server output, there should be no `[Roculus]` warning.
2. **Trigger a rate-limit violation.** Pick a remote that has a rate limit in your Remote-Guard
   config. From the client (a temporary LocalScript, or Studio's command bar in the client view),
   fire it faster than its limit, e.g. `for i = 1, 50 do remote:FireServer() end`.
3. **Trigger a schema violation.** Fire a remote with arguments of the wrong type, e.g. a string
   where the schema expects a number: `remote:FireServer("not-a-number")`.
4. **Within about 5 seconds**, on the dashboard:
   - **Overview:** both violations in the live feed, with your player name and the remote's mode.
   - **Ingestion & keys:** your test server's `JobId` under Game servers, "sending", with the
     events counted under Accepted; nothing under Refused.
   - **Players** and **Remotes:** your player and the remotes you fired.
5. **Check enforce vs shadow.** A remote in `enforce` mode should have blocked the bad calls in
   the game; in `shadow` mode they ran and were only reported.
6. **Stop the server** (`BindToClose` sends anything still queued). About 10 minutes later the
   server shows as "silent" on the Ingestion screen.

If nothing arrives: the server output (any `[Roculus]` warning), then the Ingestion screen's
Refused by reason (`bad_key` means a wrong, expired or revoked key; `invalid_schema` means the
payload didn't validate).

## Rotating the ingest key

For the shared key, see "Keys" in [deploy-oracle.md](deploy-oracle.md#8-keys). For a game with its own key:

Running servers keep the key they started with (it's read once, in `Roculus.new`), so give them
time to be replaced:

1. Dashboard → **Ingestion & keys → Keys**, unlock with the admin key, **Rotate** the ingest key
   with a grace period longer than your servers usually live (e.g. 3 or 7 days). Copy the new key
   from the one-time dialog.
2. Creator Dashboard → your experience → **Secrets** → edit `RoculusApiKey` → paste the new key.
   New servers use it from now on; old servers keep working with the old key until the grace
   period ends.
3. Watch the **Ingestion** screen. After the grace period, any server still on the old key shows
   up as `bad_key` refusals (the old key is logged as expired). Restart those servers (for example
   by publishing an update and shutting down old servers) if you want them back sooner.

If the key leaked, rotate with grace period **None**: the old key stops at once, and servers still
using it lose their events until they restart with the new secret.
