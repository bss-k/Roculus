import type { Db } from "../db/pool.js";
import { Rejection } from "../lib/rejection.js";

export interface GameInfo {
  name: string;
  universeId: number;
}

// Oldest first, so the dashboard's menu keeps its order as games are added.
export async function listGames(db: Db): Promise<GameInfo[]> {
  const { rows } = await db.query<GameInfo>(
    `SELECT name, universe_id AS "universeId" FROM games ORDER BY created_at, id`,
  );
  return rows;
}

async function gameIdFor(db: Db, universeId: number): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>("SELECT id FROM games WHERE universe_id = $1", [universeId]);
  return rows[0]?.id;
}

export async function findGame(db: Db, universeId: number): Promise<string> {
  const id = await gameIdFor(db, universeId);
  if (!id) throw new Rejection("invalid_schema", 400, "unknown game: reload the page and pick one from the list");
  return id;
}

// Caps what a leaked shared ingest key can create.
export const MAX_GAMES = 50;

export type FetchGameName = (universeId: number) => Promise<string | null>;

// The experience's public name on Roblox; null when Roblox doesn't know the universe.
export const fetchRobloxName: FetchGameName = async (universeId) => {
  const res = await fetch(`https://games.roblox.com/v1/games?universeIds=${universeId}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`games.roblox.com answered ${res.status}`);
  const body = (await res.json()) as { data?: { name?: unknown }[] };
  const name = body.data?.[0]?.name;
  return typeof name === "string" && name.trim() ? name.trim().slice(0, 100) : null;
};

/*
  Finds a game by universe ID, adding it the first time a game server connects with the shared
  key. It gets a placeholder name at once and its Roblox name in the background, so a slow or
  failing Roblox API never holds up ingest. A name that couldn't be fetched is tried again after
  an API restart; a name that isn't the placeholder is never overwritten.
*/
export function createGameRegistry(db: Db, fetchName: FetchGameName, onNameError: (err: unknown) => void) {
  const known = new Map<number, string>();

  async function fillName(id: string, universeId: number, placeholder: string) {
    try {
      const { rowCount } = await db.query("SELECT 1 FROM games WHERE id = $1 AND name = $2", [id, placeholder]);
      if (!rowCount) return;
      const name = await fetchName(universeId);
      if (name) await db.query("UPDATE games SET name = $3 WHERE id = $1 AND name = $2", [id, placeholder, name]);
    } catch (err) {
      onNameError(err);
    }
  }

  return async (_db: Db, universeId: number): Promise<string> => {
    const cached = known.get(universeId);
    if (cached) return cached;

    const placeholder = `Game ${universeId}`;
    let id = await gameIdFor(db, universeId);
    if (!id) {
      await db.query(
        `INSERT INTO games (name, universe_id) SELECT $1, $2 WHERE (SELECT count(*) FROM games) < $3
         ON CONFLICT (universe_id) DO NOTHING`,
        [placeholder, universeId, MAX_GAMES],
      );
      id = await gameIdFor(db, universeId);
    }
    if (!id) throw new Rejection("bad_key", 403, `this server already has ${MAX_GAMES} games`, { hint: "game_limit" });
    known.set(universeId, id);
    void fillName(id, universeId, placeholder);
    return id;
  };
}
