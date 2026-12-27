import { randomBytes } from "node:crypto";
import type { Db, Querier } from "../db/pool.js";
import { hashKey } from "../lib/keys.js";
import { checkPassword, generatePassword, hashPassword, needsRehash } from "../lib/passwords.js";

// owner: everything, including people. admin: view, and manage keys. viewer: view only.
export const ROLES = ["owner", "admin", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  id: string;
  username: string;
  role: Role;
}

export interface Person extends User {
  createdAt: string;
  lastSignInAt: string | null;
}

export const SESSION_DAYS = 7;

type AuditAction =
  | "sign_in"
  | "sign_in_failed"
  | "password_changed"
  | "person_added"
  | "role_changed"
  | "password_reset"
  | "person_removed";

async function audit(q: Querier, actor: string | null, action: AuditAction, target: string, detail?: object) {
  await q.query("INSERT INTO account_audit (actor, action, target, detail) VALUES ($1, $2, $3, $4)", [
    actor,
    action,
    target,
    detail ? JSON.stringify(detail) : null,
  ]);
}

async function transaction<T>(db: Db, fn: (q: Querier) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

// The first owner is the login from .env. Once anyone exists, .env no longer matters.
export async function createFirstOwner(db: Db, username: string, passwordHash: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `INSERT INTO users (username, password_hash, role)
     SELECT $1, $2, 'owner' WHERE NOT EXISTS (SELECT 1 FROM users)`,
    [username, passwordHash],
  );
  return rowCount === 1;
}

// Returns the new session's token, or null for a wrong username or password.
export async function signIn(db: Db, username: string, password: string, ip: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string; username: string; hash: string }>(
    "SELECT id, username, password_hash AS hash FROM users WHERE lower(username) = lower($1)",
    [username],
  );
  const user = rows[0];
  const ok = await checkPassword(password, user?.hash);
  if (!user) return null; // not recorded: people type passwords into the username box by mistake
  if (!ok) {
    await audit(db, null, "sign_in_failed", user.username, { ip });
    return null;
  }
  const rehashed = needsRehash(user.hash) ? await hashPassword(password) : user.hash;
  const token = randomBytes(32).toString("base64url");
  return transaction(db, async (q) => {
    await q.query("DELETE FROM sessions WHERE expires_at < now()");
    // Matching the old hash too: a password reset during the check above must win.
    const updated = await q.query("UPDATE users SET last_sign_in_at = now(), password_hash = $3 WHERE id = $1 AND password_hash = $2", [
      user.id,
      user.hash,
      rehashed,
    ]);
    if (!updated.rowCount) return null;
    await q.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3::int * interval '1 day')", [
      hashKey(token),
      user.id,
      SESSION_DAYS,
    ]);
    await audit(q, user.username, "sign_in", user.username, { ip });
    return token;
  });
}

// The role is read on every request, so a change applies at once, not at the next sign-in.
export async function findSession(db: Db, token: string): Promise<User | null> {
  const { rows } = await db.query<User>(
    `SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashKey(token)],
  );
  return rows[0] ?? null;
}

export async function signOut(db: Db, token: string): Promise<void> {
  await db.query("DELETE FROM sessions WHERE token_hash = $1", [hashKey(token)]);
}

// Every other browser signed in to this account is signed out; the one that asked stays.
export async function changePassword(db: Db, user: User, token: string, current: string, next: string): Promise<boolean> {
  const { rows } = await db.query<{ hash: string }>("SELECT password_hash AS hash FROM users WHERE id = $1", [user.id]);
  const old = rows[0]?.hash;
  if (!(await checkPassword(current, old))) return false;
  const hash = await hashPassword(next);
  return transaction(db, async (q) => {
    const updated = await q.query("UPDATE users SET password_hash = $3 WHERE id = $1 AND password_hash = $2", [user.id, old, hash]);
    if (!updated.rowCount) return false;
    await q.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [user.id, hashKey(token)]);
    await audit(q, user.username, "password_changed", user.username);
    return true;
  });
}

export async function listPeople(db: Db): Promise<Person[]> {
  const { rows } = await db.query(
    `SELECT id, username, role, created_at AS "createdAt", last_sign_in_at AS "lastSignInAt"
     FROM users ORDER BY created_at, id`,
  );
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), lastSignInAt: r.lastSignInAt?.toISOString() ?? null }));
}

export type ChangeRefusal = "not_owner" | "self" | "not_found" | "name_taken";

/*
  Runs an owner's change to somebody else. All owner rows are locked and the actor re-checked, so
  two owners removing each other take turns and the second is refused. Nobody can change their own
  role or remove themselves, so whoever acts stays an owner: there is always at least one.
*/
function asOwner<T>(db: Db, actor: User, fn: (q: Querier) => Promise<T | ChangeRefusal>): Promise<T | ChangeRefusal> {
  return transaction(db, async (q) => {
    const owners = await q.query<{ id: string }>("SELECT id FROM users WHERE role = 'owner' ORDER BY id FOR UPDATE");
    return owners.rows.some((o) => o.id === actor.id) ? fn(q) : "not_owner";
  });
}

function changeOther<T>(db: Db, actor: User, id: string, fn: (q: Querier, target: User) => Promise<T>): Promise<T | ChangeRefusal> {
  if (id === actor.id) return Promise.resolve("self");
  return asOwner(db, actor, async (q) => {
    const { rows } = await q.query<User>("SELECT id, username, role FROM users WHERE id = $1 FOR UPDATE", [id]);
    return rows[0] ? fn(q, rows[0]) : "not_found";
  });
}

// Adds a person with a generated password, returned once.
export async function addPerson(db: Db, actor: User, username: string, role: Role): Promise<{ password: string } | ChangeRefusal> {
  const password = generatePassword();
  const hash = await hashPassword(password);
  return asOwner(db, actor, async (q) => {
    const added = await q.query(
      "INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) ON CONFLICT ((lower(username))) DO NOTHING",
      [username, hash, role],
    );
    if (!added.rowCount) return "name_taken";
    await audit(q, actor.username, "person_added", username, { role });
    return { password };
  });
}

export function setRole(db: Db, actor: User, id: string, role: Role): Promise<"ok" | ChangeRefusal> {
  return changeOther(db, actor, id, async (q, target) => {
    if (target.role !== role) {
      await q.query("UPDATE users SET role = $2 WHERE id = $1", [id, role]);
      await audit(q, actor.username, "role_changed", target.username, { from: target.role, to: role });
    }
    return "ok" as const;
  });
}

async function replacePassword(q: Querier, actor: string | null, target: User, hash: string) {
  await q.query("UPDATE users SET password_hash = $2 WHERE id = $1", [target.id, hash]);
  await q.query("DELETE FROM sessions WHERE user_id = $1", [target.id]);
  await audit(q, actor, "password_reset", target.username);
}

export async function resetPassword(db: Db, actor: User, id: string): Promise<{ password: string } | ChangeRefusal> {
  const password = generatePassword();
  const hash = await hashPassword(password);
  return changeOther(db, actor, id, async (q, target) => {
    await replacePassword(q, actor.username, target, hash);
    return { password };
  });
}

// For the reset-password CLI: the way back in when an owner forgets theirs.
export async function resetPasswordByName(db: Db, username: string): Promise<string | null> {
  const password = generatePassword();
  const hash = await hashPassword(password);
  return transaction(db, async (q) => {
    const { rows } = await q.query<User>("SELECT id, username, role FROM users WHERE lower(username) = lower($1) FOR UPDATE", [username]);
    if (!rows[0]) return null;
    await replacePassword(q, null, rows[0], hash);
    return password;
  });
}

export function removePerson(db: Db, actor: User, id: string): Promise<"ok" | ChangeRefusal> {
  return changeOther(db, actor, id, async (q, target) => {
    await q.query("DELETE FROM users WHERE id = $1", [id]); // their sessions go with them
    await audit(q, actor.username, "person_removed", target.username, { role: target.role });
    return "ok" as const;
  });
}
