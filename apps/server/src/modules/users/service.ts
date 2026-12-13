import type { AuthUser, Credentials, Role, UserListItem } from '@iqra/shared';
import { and, count, eq, ne, or, sql } from 'drizzle-orm';
import type { Db, DbLike } from '../../db/client';
import { sessions, users } from '../../db/schema';
import { type AuditActor, audit } from '../../lib/audit';
import { generateTempPassword, hashPassword } from '../../lib/crypto';
import { badRequest, conflict, HttpError, notFound } from '../../lib/errors';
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

export const toUserListItem = (u: UserRow): UserListItem => ({
  id: u.id,
  role: u.role,
  name: u.name,
  loginId: u.loginId,
  active: u.active,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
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

// ---------------------------------------------------------------- admin operations
export const USER_LIST_LIMIT = 200;

/** Name or login id contains `q`, case-insensitively. Ordered by name. */
export function listUsers(db: DbLike, filter: { role?: Role; q?: string }): UserListItem[] {
  const q = filter.q?.trim();
  return db
    .select()
    .from(users)
    .where(
      and(
        filter.role ? eq(users.role, filter.role) : undefined,
        q
          ? or(
              sql`instr(lower(${users.name}), lower(${q})) > 0`,
              sql`instr(${users.loginId}, ${normalizeLoginId(q)}) > 0`,
            )
          : undefined,
      ),
    )
    .orderBy(sql`${users.name} COLLATE NOCASE`, users.id)
    .limit(USER_LIST_LIMIT)
    .all()
    .map(toUserListItem);
}

/** Creates an owner or staff login whose id is the phone number, with a temporary password. */
export async function createUserAccount(
  db: Db,
  actor: AuditActor,
  role: 'owner' | 'staff',
  input: { name: string; phone: string },
): Promise<{ user: UserListItem; credentials: Credentials }> {
  const { tempPassword, passwordHash } = await prepareCredentials();
  return db.transaction((tx) => {
    const loginId = normalizeLoginId(input.phone);
    if (tx.select({ id: users.id }).from(users).where(eq(users.loginId, loginId)).get()) {
      const message = `${loginId} already has a login`;
      throw new HttpError(409, 'LOGIN_EXISTS', message, { phone: message });
    }
    const user = insertUser(tx, { role, loginId, name: input.name, passwordHash });
    audit(tx, actor, {
      action: 'user.created',
      entity: 'user',
      entityId: user.id,
      summary: `Created ${role} login for ${user.name} (${user.loginId})`,
      details: { role },
    });
    return {
      user: toUserListItem(user),
      credentials: { loginId: user.loginId, tempPassword },
    };
  });
}

const isActiveOwner = (u: { role: Role; active: boolean }): boolean =>
  u.role === 'owner' && u.active;

const USER_FIELDS = ['name', 'active', 'role'] as const;

/**
 * Every invariant is checked inside the transaction, against the rows as they are right now:
 * - the caller cannot deactivate or demote themselves,
 * - a family account's role never changes,
 * - at least one ACTIVE owner always remains.
 * Deactivating a user ends all their sessions.
 */
export function updateUser(
  db: Db,
  actor: { id: string; name: string },
  id: string,
  patch: { name?: string; active?: boolean; role?: 'owner' | 'staff' },
  now: Date,
): UserListItem {
  return db.transaction((tx) => {
    const target = tx.select().from(users).where(eq(users.id, id)).get();
    if (!target) throw notFound('User not found');
    const next = {
      name: patch.name ?? target.name,
      active: patch.active ?? target.active,
      role: patch.role ?? target.role,
    };
    const changed = USER_FIELDS.filter((field) => next[field] !== target[field]);
    if (changed.length === 0) return toUserListItem(target);

    if (changed.includes('role') && target.role === 'family') {
      throw badRequest('A family login cannot be given another role', 'FAMILY_ROLE_LOCKED', {
        role: 'A family login cannot be given another role',
      });
    }
    const deactivating = changed.includes('active') && !next.active;
    if (target.id === actor.id && (deactivating || changed.includes('role'))) {
      throw badRequest('You cannot deactivate or demote yourself', 'SELF_CHANGE');
    }
    if (isActiveOwner(target) && !isActiveOwner(next)) {
      const others = tx
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.role, 'owner'), eq(users.active, true), ne(users.id, id)))
        .get()!.n;
      if (others === 0) throw conflict('At least one active owner must remain', 'LAST_OWNER');
    }

    tx.update(users)
      .set({ ...next, updatedAt: now.toISOString() })
      .where(eq(users.id, id))
      .run();
    if (deactivating) tx.delete(sessions).where(eq(sessions.userId, id)).run();

    const parts = changed.map((field) => {
      if (field === 'name') return `renamed to ${next.name}`;
      if (field === 'active') return next.active ? 'reactivated' : 'deactivated';
      return `role ${target.role} to ${next.role}`;
    });
    audit(tx, actor, {
      action: 'user.updated',
      entity: 'user',
      entityId: id,
      summary: `${target.name} (${target.loginId}): ${parts.join(', ')}`,
      details: {
        before: Object.fromEntries(changed.map((field) => [field, target[field]])),
        after: Object.fromEntries(changed.map((field) => [field, next[field]])),
      },
    });
    return toUserListItem(tx.select().from(users).where(eq(users.id, id)).get()!);
  });
}

/**
 * Issues a new temporary password for any login (owner, staff or family): the user must
 * choose their own at next sign-in, any lock-out is cleared, and every session ends.
 * The password itself is returned once and never written to the audit log.
 */
export async function resetPassword(
  db: Db,
  actor: AuditActor,
  userId: string,
  now: Date,
): Promise<Credentials> {
  const { tempPassword, passwordHash } = await prepareCredentials();
  return db.transaction((tx) => {
    const target = tx.select().from(users).where(eq(users.id, userId)).get();
    if (!target) throw notFound('User not found');
    tx.update(users)
      .set({
        passwordHash,
        mustChangePassword: true,
        failedLogins: 0,
        lockedUntil: null,
        updatedAt: now.toISOString(),
      })
      .where(eq(users.id, userId))
      .run();
    tx.delete(sessions).where(eq(sessions.userId, userId)).run();
    audit(tx, actor, {
      action: 'user.password_reset',
      entity: 'user',
      entityId: userId,
      summary: `Reset the password of ${target.name} (${target.loginId})`,
    });
    return { loginId: target.loginId, tempPassword };
  });
}
