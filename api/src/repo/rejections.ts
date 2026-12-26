import type { Db } from "../db/pool.js";
import type { RejectReason } from "../lib/rejection.js";

export interface RejectionRow {
  reason: RejectReason;
  apiKeyId: string | null;
  gameId: string | null; // null: use the key's own game, if it has one
  ip: string | null;
  route: string;
  detail: unknown;
}

export async function insertRejection(db: Db, row: RejectionRow): Promise<void> {
  await db.query(
    `INSERT INTO rejected_requests (reason, api_key_id, game_id, ip, route, detail)
     VALUES ($1, $2, coalesce($3, (SELECT game_id FROM api_keys WHERE id = $2)), $4, $5, $6)`,
    [row.reason, row.apiKeyId, row.gameId, row.ip, row.route, row.detail === undefined ? null : JSON.stringify(row.detail)],
  );
}
