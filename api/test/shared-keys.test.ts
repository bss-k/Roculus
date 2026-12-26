import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { displayPrefix, generateKey, hashKey } from "../src/lib/keys.js";
import { MAX_GAMES, type FetchGameName } from "../src/repo/games.js";
import { rotateKey } from "../src/repo/keys.js";
import { bearer, createGame, makeEvent, mintKey, resetDb, testApp, testDb } from "./helpers.js";

const db = testDb();
afterAll(() => db.end());

let ingest: string;
let read: string;
beforeEach(async () => {
  await resetDb(db);
  ingest = await mintKey(db, null, "ingest");
  read = await mintKey(db, null, "read");
});

const headers = (key: string, universe?: number | string) => ({
  ...bearer(key),
  ...(universe === undefined ? {} : { "x-roculus-game": String(universe) }),
});
const post = (app: ReturnType<typeof testApp>, universe?: number | string, events = [makeEvent()]) =>
  app.inject({ method: "POST", url: "/v1/events", headers: headers(ingest, universe), payload: { events } });
const get = (app: ReturnType<typeof testApp>, url: string, universe?: number | string, key = read) =>
  app.inject({ method: "GET", url, headers: headers(key, universe) });

describe("a new game with the shared ingest key", () => {
  it("is added when it connects, before any violation", async () => {
    const app = testApp(db);
    const res = await app.inject({ method: "POST", url: "/v1/connect", headers: headers(ingest, 777) });
    expect(res.statusCode).toBe(204);
    expect((await get(app, "/v1/games")).json()).toEqual({ games: [{ name: "Game 777", universeId: 777 }] });
  });

  it("keeps each game's events apart, and adds a game once when its servers race", async () => {
    const app = testApp(db);
    const sent = await Promise.all([post(app, 1), post(app, 1), post(app, 1), post(app, 2)]);
    expect(sent.map((r) => r.statusCode)).toEqual([202, 202, 202, 202]);
    expect((await get(app, "/v1/games")).json().games).toHaveLength(2);
    expect((await get(app, "/v1/stats/summary", 1)).json().total).toBe(3);
    expect((await get(app, "/v1/stats/summary", 2)).json().total).toBe(1);
  });

  it("takes its Roblox name, but never replaces a name someone chose", async () => {
    const { gameId } = await createGame(db, "My own name");
    const { rows } = await db.query<{ universe_id: number }>("SELECT universe_id FROM games WHERE id = $1", [gameId]);
    const fetchName: FetchGameName = async () => "Roblox Name";
    const app = testApp(db, {}, fetchName);
    await post(app, 5);
    await post(app, rows[0]!.universe_id);
    await expect
      .poll(async () => (await get(app, "/v1/games")).json().games.map((g: { name: string }) => g.name))
      .toEqual(["My own name", "Roblox Name"]);
  });

  it("still accepts events when the name can't be fetched", async () => {
    const app = testApp(db, {}, async () => {
      throw new Error("roblox is down");
    });
    expect((await post(app, 5)).statusCode).toBe(202);
  });

  it("must say which game it is", async () => {
    const app = testApp(db);
    for (const bad of [undefined, "0", "-1", "abc", "1.5", "9999999999999999"]) {
      expect((await post(app, bad)).statusCode).toBe(400);
    }
    expect((await get(app, "/v1/games")).json().games).toEqual([]);
  });

  it(`stops at ${MAX_GAMES} games, while the existing ones keep working`, async () => {
    await db.query("INSERT INTO games (name, universe_id) SELECT 'g', i FROM generate_series(1, $1::int) i", [MAX_GAMES]);
    const app = testApp(db);
    expect((await post(app, MAX_GAMES + 1)).statusCode).toBe(403);
    expect((await post(app, 1)).statusCode).toBe(202);
  });

  it("has its own rate limit, so a busy game doesn't block the others", async () => {
    const app = testApp(db, { INGEST_BURST: 1 });
    expect((await post(app, 1)).statusCode).toBe(202);
    expect((await post(app, 1)).statusCode).toBe(429);
    expect((await post(app, 2)).statusCode).toBe(202);
  });

  it("sees its own refused requests on its Ingestion screen, and not on another's", async () => {
    const app = testApp(db);
    await post(app, 2);
    await post(app, 1, [makeEvent({ playerId: -1 })]);
    expect((await get(app, "/v1/ingestion", 1)).json().totals.byReason.invalid_schema).toBe(1);
    expect((await get(app, "/v1/ingestion", 2)).json().totals.rejected).toBe(0);
  });
});

describe("the dashboard's shared read key", () => {
  it("never adds a game: an unknown one is refused", async () => {
    const app = testApp(db);
    expect((await get(app, "/v1/stats/summary", 404)).statusCode).toBe(400);
    expect((await get(app, "/v1/stats/summary")).statusCode).toBe(400);
    expect((await get(app, "/v1/games")).json().games).toEqual([]);
  });

  it("can't send events, and the shared ingest key can't read", async () => {
    const app = testApp(db);
    await post(app, 1);
    expect((await get(app, "/v1/stats/summary", 1, ingest)).statusCode).toBe(403);
    expect((await get(app, "/v1/games", undefined, ingest)).statusCode).toBe(403);
    const res = await app.inject({ method: "POST", url: "/v1/events", headers: headers(read, 1), payload: { events: [makeEvent()] } });
    expect(res.statusCode).toBe(403);
  });
});

describe("a game's own keys", () => {
  it("ignore X-Roculus-Game and can't list games", async () => {
    const a = await createGame(db, "A");
    const app = testApp(db);
    await post(app, 1); // another game with one event
    expect((await get(app, "/v1/stats/summary", 1, a.readKey)).json().total).toBe(0);
    expect((await get(app, "/v1/games", undefined, a.readKey)).statusCode).toBe(403);
  });
});

describe("rotating the shared key", () => {
  const rotate = (graceHours: number) => {
    const raw = generateKey();
    return rotateKey(db, {
      gameId: null,
      scope: "ingest",
      keyHash: hashKey(raw),
      keyPrefix: displayPrefix(raw),
      graceHours,
      audit: { actorKeyId: null, via: "cli" },
    });
  };

  it("keeps the old key through the grace period, and leaves games' own keys alone", async () => {
    const a = await createGame(db, "A");
    expect((await rotate(24)).status).toBe("ok");
    const app = testApp(db);
    expect((await post(app, 1)).statusCode).toBe(202);
    await rotate(0);
    expect((await post(app, 1)).statusCode).toBe(401);
    const own = await app.inject({ method: "POST", url: "/v1/events", headers: bearer(a.ingestKey), payload: { events: [makeEvent()] } });
    expect(own.statusCode).toBe(202);
  });

  it("never leaves three usable keys when rotations race", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => rotate(24)));
    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
  });

  it("refuses a shared admin key", async () => {
    await expect(mintKey(db, null, "admin")).rejects.toThrow("one game");
  });
});
