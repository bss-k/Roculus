import type { FastifyInstance } from "fastify";
import type { Db } from "../db/pool.js";
import type { TokenBucket } from "../lib/tokenBucket.js";
import { validate } from "../lib/validate.js";
import { authed, rateLimit, requireKey } from "../plugins/guards.js";
import { listGames } from "../repo/games.js";
import { getGame } from "../repo/keys.js";
import { NoQuery } from "../schemas/queries.js";

// Name and universe ID: of every game for the dashboard's game picker (shared read key only),
// or of the one game a read key is being used for.
export function gameRoutes(db: Db, bucket: TokenBucket) {
  return async (app: FastifyInstance) => {
    app.get("/v1/games", { onRequest: [requireKey(db, "read", "all"), rateLimit(bucket)] }, async (request) => {
      validate(NoQuery, request.query);
      return { games: await listGames(db) };
    });

    app.get("/v1/game", { onRequest: [requireKey(db, "read"), rateLimit(bucket)] }, async (request) => {
      validate(NoQuery, request.query);
      return { game: await getGame(db, authed(request).gameId) };
    });
  };
}
