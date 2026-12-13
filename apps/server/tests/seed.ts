import { todayIST } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import { batches, enrollments, studentAccess, students, users } from '../src/db/schema';
import { newId } from '../src/lib/ids';
import { findCurrentYear } from '../src/modules/academics/current-year';
import { insertUser, prepareCredentials } from '../src/modules/users/service';
import type { TestContext } from './helpers';

export interface Account {
  id: string;
  loginId: string;
  password: string;
  /** Session cookie header value, ready for ctx.http(cookie). */
  cookie: string;
}

async function signIn(ctx: TestContext, loginId: string, password: string): Promise<string> {
  const res = await ctx.app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ loginId, password }),
  });
  if (res.status !== 200)
    throw new Error(`test login failed for ${loginId}: ${res.status} ${await res.text()}`);
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0]!;
}

/** Inserts a user directly (bypassing any module) and signs them in. Password change is NOT forced. */
export async function seedUser(
  ctx: TestContext,
  role: 'owner' | 'staff' | 'family',
  loginId: string,
  name = loginId,
  password = 'Passw0rd!x',
): Promise<Account> {
  const creds = await prepareCredentials(password);
  const user = insertUser(ctx.db, {
    role,
    loginId,
    name,
    passwordHash: creds.passwordHash,
    mustChangePassword: false,
  });
  return {
    id: user.id,
    loginId: user.loginId,
    password,
    cookie: await signIn(ctx, user.loginId, password),
  };
}

export const seedOwner = (ctx: TestContext, loginId = '9000000001') =>
  seedUser(ctx, 'owner', loginId, 'Olivia Owner');
export const seedStaff = (ctx: TestContext, loginId = '9000000002') =>
  seedUser(ctx, 'staff', loginId, 'Sam Staff');

export function seedBatch(
  ctx: TestContext,
  name = 'Std 10 Evening',
  monthlyFee = 150000,
): { id: string; name: string } {
  const year = findCurrentYear(ctx.db)!;
  const id = newId();
  ctx.db.insert(batches).values({ id, academicYearId: year.id, name, monthlyFee }).run();
  return { id, name };
}

export interface SeededStudent {
  id: string;
  admissionNo: string;
  name: string;
  family: Account;
}

/** Inserts a student + enrollment + family login directly. Does NOT create a fee plan. */
export async function seedStudent(
  ctx: TestContext,
  batchId: string,
  opts: { name?: string; admissionNo?: string; fatherPhone?: string } = {},
): Promise<SeededStudent> {
  const n = ctx.db.select().from(students).all().length + 1;
  const admissionNo = opts.admissionNo ?? `IQ${String(n).padStart(4, '0')}`;
  const name = opts.name ?? `Student ${n}`;
  const id = newId();
  ctx.db
    .insert(students)
    .values({
      id,
      admissionNo,
      name,
      joinedOn: todayIST(ctx.now()),
      fatherName: 'Father',
      fatherPhone: opts.fatherPhone ?? '9876543210',
    })
    .run();
  ctx.db
    .insert(enrollments)
    .values({ id: newId(), studentId: id, batchId, joinedOn: todayIST(ctx.now()) })
    .run();
  const family = await seedUser(ctx, 'family', admissionNo, `Family of ${name}`);
  ctx.db.insert(studentAccess).values({ userId: family.id, studentId: id }).run();
  return { id, admissionNo, name, family };
}

export const userCount = (ctx: TestContext) => ctx.db.select().from(users).all().length;
export { eq };
