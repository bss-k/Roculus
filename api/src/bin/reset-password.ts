/*
  Gives someone a new password and prints it once: the way back in if an owner forgets theirs.

  npm run reset-password -w api -- <username>
*/
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { resetPasswordByName } from "../repo/accounts.js";

const username = process.argv[2];
if (!username) {
  console.error("usage: reset-password <username>");
  process.exit(1);
}
const db = createPool(loadConfig().DATABASE_URL);
try {
  const password = await resetPasswordByName(db, username);
  if (password) console.log(`new password for ${username} (shown once):\n\n  ${password}\n\nThey are signed out everywhere.`);
  else {
    console.error(`nobody is called "${username}"`);
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
