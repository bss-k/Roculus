import type { FastifyInstance } from "fastify";
import type { Db } from "../db/pool.js";
import type { TokenBucket } from "../lib/tokenBucket.js";
import { validate } from "../lib/validate.js";
import { authed, rateLimit, requireKey } from "../plugins/guards.js";
import { insertEvents } from "../repo/events.js";
import { EventBatch } from "../schemas/events.js";

// registerGame adds a game the first time one of its servers uses the shared key.
export function ingestRoutes(db: Db, bucket: TokenBucket, registerGame: (db: Db, universeId: number) => Promise<string>) {
  return async (app: FastifyInstance) => {
    const onRequest = [requireKey(db, "ingest", registerGame), rateLimit(bucket)];

    // Sent once when a game server starts, so a game shows up in the dashboard's menu straight
    // away rather than at its first violation.
    app.post("/v1/connect", { onRequest }, async (_request, reply) => reply.code(204).send());

    app.post(
      "/v1/events",
      { onRequest },
      async (request, reply) => {
        const { events } = validate(EventBatch, request.body);
        const key = authed(request);
        const accepted = await insertEvents(db, { gameId: key.gameId, apiKeyId: key.id }, events);
        return reply.code(202).send({ accepted });
      },
    );
  };
}
