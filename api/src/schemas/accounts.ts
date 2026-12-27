import { z } from "zod";
import { MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH } from "../lib/passwords.js";
import { ROLES } from "../repo/accounts.js";

export const USERNAME = /^[A-Za-z0-9._-]{1,64}$/;
const role = z.enum(ROLES);

export const SignInBody = z.strictObject({ username: z.string().min(1).max(200), password: z.string().min(1).max(200) });

export const ChangePasswordBody = z.strictObject({
  current: z.string().min(1).max(200),
  next: z
    .string()
    .min(MIN_PASSWORD_LENGTH)
    .refine((p) => Buffer.byteLength(p) <= MAX_PASSWORD_BYTES, `at most ${MAX_PASSWORD_BYTES} bytes`),
});

export const AddPersonBody = z.strictObject({ username: z.string().regex(USERNAME), role });
export const RoleBody = z.strictObject({ role });
export const PersonParams = z.strictObject({ id: z.uuid() });
