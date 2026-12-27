/*
  Signing in, and the people who can. These routes use the session cookie, never an API key.

  /auth/check is what Caddy asks before it serves anything of the dashboard (forward_auth in
  caddy/Caddyfile): 2xx lets the request through, anything else is sent to the browser as it is.

  The cookie covers LOGIN_DOMAIN and its subdomains, so signing in at example.com also signs you
  in at roculus.example.com. SameSite=Lax keeps other sites from sending it with a POST or DELETE.

  Refusals are answered here instead of thrown as Rejections: rejected_requests is about game
  servers and API keys, and a mistyped password would show up there as a bad key.
*/
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import type { Db } from "../db/pool.js";
import type { TokenBucket } from "../lib/tokenBucket.js";
import { validate } from "../lib/validate.js";
import {
  addPerson,
  changePassword,
  findSession,
  listPeople,
  removePerson,
  resetPassword,
  SESSION_DAYS,
  setRole,
  signIn,
  signOut,
  type ChangeRefusal,
  type User,
} from "../repo/accounts.js";
import { AddPersonBody, ChangePasswordBody, PersonParams, RoleBody, SignInBody } from "../schemas/accounts.js";
import { EmptyBody } from "../schemas/queries.js";

const COOKIE = "roculus_session";

function sessionToken(request: FastifyRequest): string | null {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [name, value] = part.trim().split("=", 2);
    if (name === COOKIE && value) return value;
  }
  return null;
}

const REFUSALS: Record<ChangeRefusal, [status: number, message: string]> = {
  not_owner: [403, "only owners can manage people"],
  self: [400, "you can't do this to your own account"],
  not_found: [404, "that person no longer has an account"],
  name_taken: [409, "that username is taken"],
};

const signedOut = (reply: FastifyReply) => reply.code(401).send({ error: "signed_out", message: "sign in first" });

export function authRoutes(db: Db, config: Config, attempts: TokenBucket) {
  // Without LOGIN_DOMAIN (local dev) the login page is Vite's own.
  const loginUrl = config.LOGIN_DOMAIN ? `https://${config.LOGIN_DOMAIN}/login` : "/login.html";
  const homeUrl = config.HOME_UPSTREAM ? `https://${config.LOGIN_DOMAIN}/` : null;
  // DOMAIN can list several names while one replaces another: the first is the current one.
  const domain = config.DOMAIN?.split(/[\s,]+/).find(Boolean);
  const dashboardUrl = domain ? `https://${domain}/` : "/";
  const cookie = (value: string, maxAge: number) =>
    `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax` +
    (config.LOGIN_DOMAIN ? `; Domain=${config.LOGIN_DOMAIN}; Secure` : "");

  function overLimit(key: string, reply: FastifyReply): boolean {
    const { ok, retryAfterSeconds } = attempts.take(key);
    if (!ok) {
      reply.code(429).header("retry-after", String(retryAfterSeconds));
      reply.send({ error: "rate_limited", message: "Too many tries. Wait a minute, then try again." });
    }
    return !ok;
  }

  async function currentUser(request: FastifyRequest): Promise<User | null> {
    const token = sessionToken(request);
    return token ? findSession(db, token) : null;
  }

  return async (app: FastifyInstance) => {
    app.addHook("onSend", async (_request, reply) => {
      reply.header("cache-control", "no-store");
    });

    app.get("/auth/check", async (request, reply) => {
      // The path as the browser sent it, still encoded. nginx only forwards /dash calls whose raw
      // path has these exact prefixes, so an encoded variant can't slip past this check.
      const uri = String(request.headers["x-forwarded-uri"] ?? "/");
      const user = await currentUser(request);
      if (!user) {
        const isPage = !uri.startsWith("/dash/") && request.headers.accept?.includes("text/html");
        return isPage ? reply.redirect(loginUrl, 302) : signedOut(reply);
      }
      if (uri.startsWith("/dash/admin/") && user.role === "viewer") {
        return reply.code(403).send({ error: "forbidden", message: "your account can only view" });
      }
      return reply.code(204).send();
    });

    app.get("/auth/me", async (request, reply) => {
      const user = await currentUser(request);
      return user ? { ...user, dashboardUrl, homeUrl } : signedOut(reply);
    });

    app.post("/auth/login", async (request, reply) => {
      const { username, password } = validate(SignInBody, request.body);
      if (overLimit(`ip:${request.ip}`, reply)) return reply;
      const token = await signIn(db, username, password, request.ip);
      if (!token) return reply.code(401).send({ error: "wrong_login", message: "Wrong username or password." });
      reply.header("set-cookie", cookie(token, SESSION_DAYS * 86_400));
      return { dashboardUrl };
    });

    app.post("/auth/logout", async (request, reply) => {
      const token = sessionToken(request);
      if (token) await signOut(db, token);
      return reply.header("set-cookie", cookie("", 0)).code(204).send();
    });

    app.post("/auth/password", async (request, reply) => {
      const user = await currentUser(request);
      if (!user) return signedOut(reply);
      const { current, next } = validate(ChangePasswordBody, request.body);
      if (overLimit(`user:${user.id}`, reply)) return reply;
      if (!(await changePassword(db, user, sessionToken(request)!, current, next))) {
        return reply.code(400).send({ error: "wrong_password", message: "Your current password isn't right." });
      }
      return reply.code(204).send();
    });

    app.register(async (people) => {
      const actors = new WeakMap<FastifyRequest, User>();
      people.addHook("onRequest", async (request, reply) => {
        const user = await currentUser(request);
        if (!user) return signedOut(reply);
        if (user.role !== "owner") return refuse(reply, "not_owner");
        actors.set(request, user);
      });
      const refuse = (reply: FastifyReply, why: ChangeRefusal) =>
        reply.code(REFUSALS[why][0]).send({ error: why, message: REFUSALS[why][1] });

      people.get("/auth/people", async () => ({ items: await listPeople(db) }));

      people.post("/auth/people", async (request, reply) => {
        const { username, role } = validate(AddPersonBody, request.body);
        const result = await addPerson(db, actors.get(request)!, username, role);
        return typeof result === "string" ? refuse(reply, result) : reply.code(201).send(result);
      });

      people.post("/auth/people/:id/role", async (request, reply) => {
        const { id } = validate(PersonParams, request.params);
        const { role } = validate(RoleBody, request.body);
        const result = await setRole(db, actors.get(request)!, id, role);
        return result === "ok" ? reply.code(204).send() : refuse(reply, result);
      });

      people.post("/auth/people/:id/reset-password", async (request, reply) => {
        const { id } = validate(PersonParams, request.params);
        validate(EmptyBody, request.body);
        const result = await resetPassword(db, actors.get(request)!, id);
        return typeof result === "string" ? refuse(reply, result) : result;
      });

      people.delete("/auth/people/:id", async (request, reply) => {
        const { id } = validate(PersonParams, request.params);
        const result = await removePerson(db, actors.get(request)!, id);
        return result === "ok" ? reply.code(204).send() : refuse(reply, result);
      });
    });
  };
}
