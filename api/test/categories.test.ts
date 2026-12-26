import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bearer, createGame, makeEvent, resetDb, testApp, testDb } from "./helpers.js";

const db = testDb();
const app = testApp(db);
afterAll(() => db.end());

let game: Awaited<ReturnType<typeof createGame>>;
beforeEach(async () => {
  await resetDb(db);
  game = await createGame(db);
});

const post = (events: object[]) =>
  app.inject({ method: "POST", url: "/v1/events", headers: bearer(game.ingestKey), payload: { events } });
const get = async (url: string) => (await app.inject({ method: "GET", url, headers: bearer(game.readKey) })).json();

const moved = () => ({ ...makeEvent({ rule: "MovedTooFar" }), category: "movement", remote: undefined });

describe("event categories", () => {
  it("stores behaviour checks without a remote and keeps them off the Remotes screens", async () => {
    expect((await post([makeEvent(), moved(), moved()])).statusCode).toBe(202);
    expect((await get("/v1/stats/summary")).byCategory).toEqual([
      { category: "movement", count: 2 },
      { category: "remote", count: 1 },
    ]);
    expect((await get("/v1/stats/top-remotes")).remotes).toEqual([{ remote: "Attack", count: 1 }]);
    expect((await get("/v1/remotes")).items.map((r: { remote: string }) => r.remote)).toEqual(["Attack"]);
    const player = await get("/v1/players/12345");
    expect(player.byRemote).toEqual([{ remote: "Attack", count: 1 }]);
    expect(player.byCategory).toEqual([{ category: "movement", count: 2 }, { category: "remote", count: 1 }]);
    expect((await get("/v1/players")).items[0].remotes).toBe(1);
  });

  it("filters violations by category", async () => {
    await post([makeEvent(), moved()]);
    const { items } = await get("/v1/violations?category=movement");
    expect(items).toMatchObject([{ category: "movement", remote: null, rule: "MovedTooFar" }]);
    expect((await get("/v1/violations?category=nope")).error).toBe("invalid_schema");
  });

  it("sorts events from clients that send no category", async () => {
    await post([makeEvent(), makeEvent({ remote: "AntiCheat", rule: "KickThreshold" })]);
    const { items } = await get("/v1/violations");
    expect(items.map((v: { category: string; remote: string | null }) => [v.category, v.remote]).sort()).toEqual([
      ["movement", null],
      ["remote", "Attack"],
    ]);
  });

  it("refuses an unknown category, and a remote call with no remote", async () => {
    expect((await post([{ ...makeEvent(), category: "nope" }])).statusCode).toBe(400);
    expect((await post([{ ...makeEvent(), category: "remote", remote: undefined }])).statusCode).toBe(400);
    expect((await post([{ ...makeEvent(), remote: undefined }])).statusCode).toBe(400);
  });
});
