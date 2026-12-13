import type { Credentials } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import type { Config } from '../../config';
import type { Db } from '../../db/client';
import { users } from '../../db/schema';
import { createOwner } from './admin';

const SYSTEM_ACTOR = { id: null, name: 'System' };
const CLI_HINT =
  'or run: pnpm --filter @iqra/server cli create-owner --name "<name>" --phone <10-digit phone>';

const warn = (msg: string) => console.warn(JSON.stringify({ level: 'warn', msg }));

function banner(name: string, credentials: Credentials): string {
  const rule = '='.repeat(66);
  return [
    '',
    rule,
    '  IQRA: first owner account created',
    '',
    `  Name:            ${name}`,
    `  Login ID:        ${credentials.loginId}`,
    `  Temp password:   ${credentials.tempPassword}`,
    '',
    '  This password is shown once. Sign in now and choose a new one.',
    '  Then remove INITIAL_OWNER_NAME and INITIAL_OWNER_PHONE from the environment.',
    rule,
    '',
  ].join('\n');
}

/**
 * Creates the first owner from INITIAL_OWNER_NAME / INITIAL_OWNER_PHONE when the database has
 * no owner yet. Safe to run on every boot (a no-op once an owner exists) and it never throws:
 * a bad value must not stop the server, so it prints a warning instead.
 */
export async function bootstrapInitialOwner(db: Db, config: Config): Promise<void> {
  if (db.select({ id: users.id }).from(users).where(eq(users.role, 'owner')).get()) return;

  const { INITIAL_OWNER_NAME: name, INITIAL_OWNER_PHONE: phone } = config;
  if (!name && !phone) {
    warn(`No owner account exists. Set INITIAL_OWNER_NAME and INITIAL_OWNER_PHONE, ${CLI_HINT}`);
    return;
  }
  if (!name || !phone) {
    warn(
      `Set both INITIAL_OWNER_NAME and INITIAL_OWNER_PHONE to create the first owner, ${CLI_HINT}`,
    );
    return;
  }
  try {
    const { user, credentials } = await createOwner(db, { name, phone }, SYSTEM_ACTOR);
    console.log(banner(user.name, credentials));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    warn(`Could not create the initial owner from INITIAL_OWNER_*: ${reason}. Fix it, ${CLI_HINT}`);
  }
}
