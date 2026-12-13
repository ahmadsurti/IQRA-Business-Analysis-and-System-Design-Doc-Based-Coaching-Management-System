import type { AuthUser, Role } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { users } from '../../db/schema';
import { generateTempPassword, hashPassword } from '../../lib/crypto';
import { newId } from '../../lib/ids';

export type UserRow = typeof users.$inferSelect;

/** Logins are case-insensitive and ignore spaces: "IQ 0042" == "iq0042". */
export const normalizeLoginId = (raw: string): string =>
  raw.trim().toLowerCase().replace(/\s+/g, '');

export const toAuthUser = (u: UserRow): AuthUser => ({
  id: u.id,
  role: u.role,
  name: u.name,
  loginId: u.loginId,
  mustChangePassword: u.mustChangePassword,
});

/**
 * Hashing is async but SQLite transactions are synchronous, so ALWAYS call this BEFORE
 * `db.transaction(...)` and pass the resulting hash into `insertUser` inside it.
 */
export async function prepareCredentials(
  password?: string,
): Promise<{ tempPassword: string; passwordHash: string }> {
  const tempPassword = password ?? generateTempPassword();
  return { tempPassword, passwordHash: await hashPassword(tempPassword) };
}

export interface NewUser {
  role: Role;
  loginId: string;
  name: string;
  passwordHash: string;
  /** Temporary credentials force a password change at first sign-in (default true). */
  mustChangePassword?: boolean;
}

/** Synchronous insert; safe inside a transaction. Throws on duplicate loginId (unique index). */
export function insertUser(db: DbLike, input: NewUser): UserRow {
  const row = {
    id: newId(),
    role: input.role,
    loginId: normalizeLoginId(input.loginId),
    name: input.name,
    passwordHash: input.passwordHash,
    mustChangePassword: input.mustChangePassword ?? true,
  };
  db.insert(users).values(row).run();
  return db.select().from(users).where(eq(users.id, row.id)).get()!;
}
