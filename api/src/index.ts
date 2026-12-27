import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { BCRYPT_HASH } from "./lib/passwords.js";
import { createFirstOwner } from "./repo/accounts.js";
import { USERNAME } from "./schemas/accounts.js";
import { buildServer } from "./server.js";

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const app = buildServer({ config, db });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await app.close();
    await db.end();
    process.exit(0);
  });
}

const { DASHBOARD_USER: owner, DASHBOARD_PASSWORD_HASH: hash } = config;
if (owner && hash) {
  // A bad value is reported, not fatal: game servers must be able to report either way.
  if (!USERNAME.test(owner) || !BCRYPT_HASH.test(hash)) {
    app.log.error("DASHBOARD_USER or DASHBOARD_PASSWORD_HASH is malformed, so it can't become the first account (see .env.example)");
  } else if (await createFirstOwner(db, owner, hash)) app.log.info(`created the first owner account: ${owner}`);
}

await app.listen({ host: config.HOST, port: config.PORT });
