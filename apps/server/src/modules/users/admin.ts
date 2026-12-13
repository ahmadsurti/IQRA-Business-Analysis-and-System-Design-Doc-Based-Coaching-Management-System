import { type Credentials, staffCreateSchema, type UserListItem } from '@iqra/shared';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { users } from '../../db/schema';
import type { AuditActor } from '../../lib/audit';
import { createUserAccount, normalizeLoginId, resetPassword, toUserListItem } from './service';

/** Operator commands (CLI, first-run bootstrap) have no signed-in user to blame in the audit log. */
export const CLI_ACTOR: AuditActor = { id: null, name: 'Command line' };

/** Validates like the API does, then creates an owner. Throws an Error with a readable message. */
export async function createOwner(
  db: Db,
  input: { name: string; phone: string },
  actor: AuditActor = CLI_ACTOR,
): Promise<{ user: UserListItem; credentials: Credentials }> {
  const parsed = staffCreateSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '),
    );
  }
  return createUserAccount(db, actor, 'owner', parsed.data);
}

export async function resetPasswordByLoginId(
  db: Db,
  loginId: string,
  actor: AuditActor = CLI_ACTOR,
  now: Date = new Date(),
): Promise<Credentials> {
  const user = db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.loginId, normalizeLoginId(loginId)))
    .get();
  if (!user) throw new Error(`No user has the login ID "${loginId}"`);
  return resetPassword(db, actor, user.id, now);
}

/** Every login, owners first, then staff, then family; unlike the API this is not capped. */
export function listAllUsers(db: Db): UserListItem[] {
  return db
    .select()
    .from(users)
    .orderBy(
      sql`CASE ${users.role} WHEN 'owner' THEN 0 WHEN 'staff' THEN 1 ELSE 2 END`,
      sql`${users.name} COLLATE NOCASE`,
      users.id,
    )
    .all()
    .map(toUserListItem);
}

/** A plain-text table, one string per line (header first). */
export function formatUserTable(rows: UserListItem[]): string[] {
  const header = ['ROLE', 'LOGIN ID', 'NAME', 'STATUS', 'LAST SIGN-IN'];
  const body = rows.map((u) => [
    u.role,
    u.loginId,
    u.name,
    u.active ? 'active' : 'inactive',
    u.lastLoginAt ?? 'never',
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((row) => row[i]!.length)));
  const line = (cells: string[]) =>
    cells
      .map((cell, i) => cell.padEnd(widths[i]!))
      .join('  ')
      .trimEnd();
  return [line(header), ...body.map(line)];
}
