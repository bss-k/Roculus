/*
  Route guards, run as onRequest hooks (before the body is even read):
    requireKey(scope)  -> Authorization: Bearer <key>, must be usable (not revoked or expired)
                          and have this scope. A shared key also needs X-Roculus-Game (a universe
                          ID) to say which game the request is about; a game's own key ignores it.
    rateLimit(bucket)  -> one token per request, per key and game (so one busy game can't use up
                          the shared key's allowance for the others)
*/
import type { FastifyRequest, onRequestAsyncHookHandler } from "fastify";
import type { Db } from "../db/pool.js";
import { hashKey, parseBearer } from "../lib/keys.js";
import { Rejection } from "../lib/rejection.js";
import type { TokenBucket } from "../lib/tokenBucket.js";
import { findGame } from "../repo/games.js";
import { lookupKey, type ActiveKey, type KeyScope } from "../repo/keys.js";

declare module "fastify" {
  interface FastifyRequest {
    auth: ActiveKey | null;
  }
}

type ResolveGame = (db: Db, universeId: number) => Promise<string>;

// `game` turns the universe a shared key names into a game id. "all" is for endpoints about
// every game: they need a shared key and no X-Roculus-Game.
export function requireKey(db: Db, scope: KeyScope, game: ResolveGame | "all" = findGame): onRequestAsyncHookHandler {
  return async (request) => {
    const raw = parseBearer(request.headers.authorization);
    if (!raw) throw new Rejection("bad_key", 401, "missing or malformed bearer token", { hint: "malformed" });

    const found = await lookupKey(db, hashKey(raw));
    if (found.status === "expired") {
      // A rotated key past its grace period. Logged against that key, so the game's Ingestion
      // screen shows servers still sending it.
      throw new Rejection("bad_key", 401, "key expired", { hint: "expired" }, {}, found.keyId);
    }
    if (found.status !== "ok") {
      const keyId = found.status === "revoked" ? found.keyId : undefined;
      throw new Rejection("bad_key", 401, "unknown or revoked key", { hint: "unknown_or_revoked" }, {}, keyId);
    }
    const key = found.key;

    request.auth = key;
    if (key.scope !== scope) {
      throw new Rejection("bad_key", 403, `this endpoint needs a ${scope} key`, { hint: "wrong_scope" });
    }
    if (game === "all") {
      if (key.gameId) throw new Rejection("bad_key", 403, `this endpoint needs a ${scope} key for all games`, { hint: "wrong_scope" });
    } else if (!key.gameId) {
      const header = request.headers["x-roculus-game"];
      const universeId = typeof header === "string" && /^[1-9]\d{0,15}$/.test(header) ? Number(header) : NaN;
      if (!Number.isSafeInteger(universeId)) {
        throw new Rejection("invalid_schema", 400, "a shared key needs X-Roculus-Game: <universe id>");
      }
      key.gameId = await game(db, universeId);
    }
  };
}

export function rateLimit(bucket: TokenBucket): onRequestAsyncHookHandler {
  return async (request) => {
    const key = request.auth;
    if (!key) throw new Error("route is missing requireKey()");
    const { ok, retryAfterSeconds } = bucket.take(`${key.id}:${key.gameId}`);
    if (!ok) {
      throw new Rejection("rate_limited", 429, "rate limit exceeded", undefined, {
        "retry-after": String(retryAfterSeconds),
      });
    }
  };
}

// For handlers about one game, behind requireKey: the key and its game are guaranteed to be set.
export function authed(request: FastifyRequest): ActiveKey & { gameId: string } {
  const { auth } = request;
  if (!auth?.gameId) throw new Error("route is missing requireKey()");
  return { ...auth, gameId: auth.gameId };
}
