import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";

const COST = 12;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything after this

export const BCRYPT_HASH = /^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/;

export const hashPassword = (password: string) => bcrypt.hash(password, COST);

// For an account somebody else sets up: 128 random bits, shown once.
export const generatePassword = () => randomBytes(16).toString("base64url");

export const needsRehash = (hash: string) => bcrypt.getRounds(hash) !== COST;

// An unknown username is checked against this, so it takes as long to refuse as a wrong password.
const nobody = hashPassword(generatePassword());

export async function checkPassword(password: string, hash: string | undefined): Promise<boolean> {
  // $2y$ (htpasswd, PHP) is the same algorithm as $2b$, under a name this library doesn't know.
  const matches = await bcrypt.compare(password, hash?.replace(/^\$2y\$/, "$2b$") ?? (await nobody));
  return matches && hash !== undefined;
}
