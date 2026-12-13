import type { StudentSummary } from '@iqra/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { batches, enrollments, students } from '../../db/schema';

/** Compact student cards (with active batches), ordered by name. Unknown ids are skipped. */
export function getStudentSummaries(db: DbLike, ids: string[]): StudentSummary[] {
  if (ids.length === 0) return [];
  const rows = db
    .select()
    .from(students)
    .where(inArray(students.id, ids))
    .orderBy(asc(students.name))
    .all();
  const batchRows = db
    .select({ studentId: enrollments.studentId, id: batches.id, name: batches.name })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(and(inArray(enrollments.studentId, ids), eq(enrollments.status, 'active')))
    .orderBy(asc(batches.name))
    .all();
  const byStudent = new Map<string, { id: string; name: string }[]>();
  for (const b of batchRows) {
    const list = byStudent.get(b.studentId) ?? [];
    list.push({ id: b.id, name: b.name });
    byStudent.set(b.studentId, list);
  }
  return rows.map((s) => ({
    id: s.id,
    admissionNo: s.admissionNo,
    name: s.name,
    status: s.status,
    batches: byStudent.get(s.id) ?? [],
  }));
}
