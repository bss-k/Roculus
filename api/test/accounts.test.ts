import bcrypt from "bcrypt";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { generatePassword } from "../src/lib/passwords.js";
import { createFirstOwner, resetPasswordByName, signIn, type Role } from "../src/repo/accounts.js";
import { rejections, resetDb, testApp, testDb } from "./helpers.js";

const db = testDb();
const config = { LOGIN_DOMAIN: "example.test", DOMAIN: "roculus.example.test, old.example.test", HOME_UPSTREAM: "home:8080" };
let app = testApp(db, config);
const ownerPassword = generatePassword();

type Method = "GET" | "POST" | "DELETE";
const call = (method: Method, url: string, cookie?: string, payload?: object, headers = {}) =>
  app.inject({ method, url, payload, headers: { ...(cookie && { cookie }), ...headers } });

async function login(username: string, password: string) {
  const res = await call("POST", "/auth/login", undefined, { username, password });
  return { res, cookie: String(res.headers["set-cookie"] ?? "").split(";")[0]! };
}

async function add(owner: string, username: string, role: Role) {
  const { password } = (await call("POST", "/auth/people", owner, { username, role })).json();
  const { items } = (await call("GET", "/auth/people", owner)).json();
  const id = items.find((p: { username: string }) => p.username === username).id as string;
  return { id, password, cookie: (await login(username, password)).cookie };
}

const audit = async () =>
  (await db.query<{ actor: string | null; action: string; target: string }>("SELECT actor, action, target FROM account_audit ORDER BY id")).rows;

let owner: string;
beforeEach(async () => {
  await resetDb(db);
  app = testApp(db, config); // fresh login limits
  // Cost 4, unlike new passwords: a hash made elsewhere, as the one from .env is.
  await createFirstOwner(db, "Boss", await bcrypt.hash(ownerPassword, 4));
  owner = (await login("boss", ownerPassword)).cookie;
});
afterAll(() => db.end());

describe("signing in", () => {
  it("sets a cookie for the login domain and its subdomains, and points at the dashboard", async () => {
    const { res } = await login("BOSS", ownerPassword);
    expect(res.json()).toEqual({ dashboardUrl: "https://roculus.example.test/" });
    expect(res.headers["set-cookie"]).toMatch(/^roculus_session=.{43}; Path=\/; Max-Age=604800; HttpOnly; SameSite=Lax; Domain=example\.test; Secure$/);
  });

  it("stores no token or password, and strengthens a hash from .env", async () => {
    const { rows } = await db.query("SELECT s.token_hash, u.password_hash FROM sessions s JOIN users u ON u.id = s.user_id");
    expect(rows[0].token_hash.toString("base64url")).not.toBe(owner.split("=")[1]);
    expect(rows[0].password_hash).toMatch(/^\$2b\$12\$/);
    expect((await login("Boss", ownerPassword)).res.statusCode).toBe(200);
  });

  it("gives the same answer for a wrong password and an unknown name, and doesn't log a bad API key", async () => {
    const wrong = await login("Boss", "nope");
    const unknown = await login("Nobody", "nope");
    expect(wrong.res.statusCode).toBe(401);
    expect(unknown.res.json()).toEqual(wrong.res.json());
    expect(wrong.res.headers["set-cookie"]).toBeUndefined();
    expect(await rejections(db)).toEqual([]);
    expect((await audit()).filter((a) => a.action === "sign_in_failed")).toEqual([{ actor: null, action: "sign_in_failed", target: "Boss" }]);
  });

  it("limits guesses, even with the right password", async () => {
    app = testApp(db, { ...config, LOGIN_BURST: 2 });
    await login("Boss", "a");
    await login("Boss", "b");
    const { res } = await login("Boss", ownerPassword);
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("accepts a $2y$ hash", async () => {
    await resetDb(db);
    await createFirstOwner(db, "Boss", (await bcrypt.hash(ownerPassword, 4)).replace("$2b$", "$2y$"));
    expect(await signIn(db, "Boss", ownerPassword, "::1")).not.toBeNull();
  });

  it("only makes the .env account when nobody has one", async () => {
    expect(await createFirstOwner(db, "Second", "x")).toBe(false);
  });

  it("ends on sign out and on expiry", async () => {
    await call("POST", "/auth/logout", owner);
    expect((await call("GET", "/auth/me", owner)).statusCode).toBe(401);
    const again = (await login("Boss", ownerPassword)).cookie;
    await db.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
    expect((await call("GET", "/auth/me", again)).statusCode).toBe(401);
  });
});

describe("/auth/check, which Caddy asks before serving the dashboard", () => {
  const check = (uri: string, cookie?: string, accept = "text/html") =>
    call("GET", "/auth/check", cookie, undefined, { "x-forwarded-uri": uri, accept });

  it("sends a signed-out page to the login, and answers data calls with 401", async () => {
    const page = await check("/");
    expect([page.statusCode, page.headers.location]).toEqual([302, "https://example.test/login"]);
    expect((await check("/dash/v1/games")).statusCode).toBe(401);
    expect((await check("/assets/index.js", undefined, "*/*")).statusCode).toBe(401);
    expect((await check("/", "roculus_session=made-up")).statusCode).toBe(302);
  });

  it("lets viewers look but not manage keys", async () => {
    const viewer = await add(owner, "Vi", "viewer");
    const admin = await add(owner, "Ad", "admin");
    expect((await check("/dash/v1/games", viewer.cookie)).statusCode).toBe(204);
    expect((await check("/dash/admin/keys", viewer.cookie)).statusCode).toBe(403);
    expect((await check("/dash/admin/keys", admin.cookie)).statusCode).toBe(204);
  });
});

describe("people", () => {
  it("only owners can see or change them", async () => {
    const admin = await add(owner, "Ad", "admin");
    for (const cookie of [admin.cookie, undefined]) {
      const status = cookie ? 403 : 401;
      expect((await call("GET", "/auth/people", cookie)).statusCode).toBe(status);
      expect((await call("POST", "/auth/people", cookie, { username: "x", role: "owner" })).statusCode).toBe(status);
      expect((await call("POST", `/auth/people/${admin.id}/role`, cookie, { role: "owner" })).statusCode).toBe(status);
      expect((await call("POST", `/auth/people/${admin.id}/reset-password`, cookie)).statusCode).toBe(status);
      expect((await call("DELETE", `/auth/people/${admin.id}`, cookie)).statusCode).toBe(status);
    }
  });

  it("refuses a taken name in any case, and a malformed one", async () => {
    expect((await call("POST", "/auth/people", owner, { username: "bOSS", role: "viewer" })).statusCode).toBe(409);
    expect((await call("POST", "/auth/people", owner, { username: "a b", role: "viewer" })).statusCode).toBe(400);
    expect((await call("POST", "/auth/people", owner, { username: "ok", role: "king" })).statusCode).toBe(400);
  });

  it("applies a role change at once", async () => {
    const vi = await add(owner, "Vi", "viewer");
    await call("POST", `/auth/people/${vi.id}/role`, owner, { role: "admin" });
    expect((await call("GET", "/auth/me", vi.cookie)).json()).toMatchObject({ username: "Vi", role: "admin", homeUrl: "https://example.test/" });
  });

  it("signs people out when they are removed or their password is reset", async () => {
    const a = await add(owner, "Aa", "viewer");
    const b = await add(owner, "Bb", "viewer");
    const { password } = (await call("POST", `/auth/people/${a.id}/reset-password`, owner)).json();
    expect((await call("DELETE", `/auth/people/${b.id}`, owner)).statusCode).toBe(204);
    expect((await call("GET", "/auth/me", a.cookie)).statusCode).toBe(401);
    expect((await call("GET", "/auth/me", b.cookie)).statusCode).toBe(401);
    expect((await login("Aa", a.password)).res.statusCode).toBe(401);
    expect((await login("Aa", password)).res.statusCode).toBe(200);
  });

  it("always leaves an owner, even when two remove each other at once", async () => {
    const me = (await call("GET", "/auth/me", owner)).json().id;
    expect((await call("DELETE", `/auth/people/${me}`, owner)).statusCode).toBe(400);
    expect((await call("POST", `/auth/people/${me}/role`, owner, { role: "viewer" })).statusCode).toBe(400);
    const other = await add(owner, "Co", "owner");
    await Promise.all([call("DELETE", `/auth/people/${other.id}`, owner), call("DELETE", `/auth/people/${me}`, other.cookie)]);
    expect((await db.query("SELECT 1 FROM users WHERE role = 'owner'")).rowCount).toBe(1);
  });

  it("records who did what", async () => {
    const vi = await add(owner, "Vi", "viewer");
    await call("POST", `/auth/people/${vi.id}/role`, owner, { role: "admin" });
    await call("DELETE", `/auth/people/${vi.id}`, owner);
    expect((await audit()).map((a) => `${a.actor} ${a.action} ${a.target}`)).toEqual([
      "Boss sign_in Boss",
      "Boss person_added Vi",
      "Vi sign_in Vi",
      "Boss role_changed Vi",
      "Boss person_removed Vi",
    ]);
  });
});

describe("passwords", () => {
  it("changes your own with the current one, keeping only this browser signed in", async () => {
    const other = (await login("Boss", ownerPassword)).cookie;
    const next = generatePassword();
    expect((await call("POST", "/auth/password", owner, { current: "nope", next })).statusCode).toBe(400);
    expect((await call("POST", "/auth/password", owner, { current: ownerPassword, next: "short" })).statusCode).toBe(400);
    expect((await call("POST", "/auth/password", owner, { current: ownerPassword, next: "é".repeat(40) })).statusCode).toBe(400);
    expect((await call("POST", "/auth/password", owner, { current: ownerPassword, next })).statusCode).toBe(204);
    expect((await call("GET", "/auth/me", owner)).statusCode).toBe(200);
    expect((await call("GET", "/auth/me", other)).statusCode).toBe(401);
    expect((await login("Boss", next)).res.statusCode).toBe(200);
  });

  it("can be reset from the server", async () => {
    const password = await resetPasswordByName(db, "boss");
    expect((await login("Boss", password!)).res.statusCode).toBe(200);
    expect(await resetPasswordByName(db, "nobody")).toBeNull();
  });
});
