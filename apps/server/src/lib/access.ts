import { type AuthUser, can, type Permission } from '@iqra/shared';
import { and, eq } from 'drizzle-orm';
import type { DbLike } from '../db/client';
import { studentAccess, students } from '../db/schema';
import { forbidden, notFound } from './errors';

/** Student ids a family login may see. */
export function accessibleStudentIds(db: DbLike, userId: string): string[] {
  return db
    .select({ id: studentAccess.studentId })
    .from(studentAccess)
    .where(eq(studentAccess.userId, userId))
    .all()
    .map((r) => r.id);
}

/**
 * Gate for endpoints that serve one student to either staff or that student's family.
 * - owner/staff: must hold `staffPermission`.
 * - family: must be linked to the student; otherwise we answer 404 (never reveal existence).
 */
export function assertStudentAccess(
  db: DbLike,
  user: AuthUser,
  studentId: string,
  staffPermission: Permission,
): void {
  if (user.role === 'family') {
    const link = db
      .select({ s: studentAccess.studentId })
      .from(studentAccess)
      .where(and(eq(studentAccess.userId, user.id), eq(studentAccess.studentId, studentId)))
      .get();
    if (!link) throw notFound('Student not found');
    return;
  }
  if (!can(user.role, staffPermission)) throw forbidden();
  const exists = db
    .select({ id: students.id })
    .from(students)
    .where(eq(students.id, studentId))
    .get();
  if (!exists) throw notFound('Student not found');
}
