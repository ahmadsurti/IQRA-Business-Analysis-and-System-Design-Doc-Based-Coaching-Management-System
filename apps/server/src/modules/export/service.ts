import { createReadStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { type AuthUser, addMonths } from '@iqra/shared';
import { and, asc, eq, gte, lte, type SQL } from 'drizzle-orm';
import type { Db, DbLike, Sqlite } from '../../db/client';
import { attendanceMarks, attendanceSessions, batches, payments, students } from '../../db/schema';
import { audit } from '../../lib/audit';
import { snapshotDatabase } from '../../lib/backup';
import { HttpError, notFound } from '../../lib/errors';
import { outstandingByStudent } from '../fees/service';
import { getStudentSummaries } from '../students/summary';
import { toCsv } from './csv';

export interface DateRange {
  from: string;
  to: string;
}

const MAX_RANGE_DAYS = 366;
const DAY_MS = 86_400_000;

const validationError = (field: string, message: string) =>
  new HttpError(422, 'VALIDATION', message, { [field]: message });

/** A missing end of the range falls back to that end of the current month. */
export function resolveRange(query: { from?: string; to?: string }, today: string): DateRange {
  const month = today.slice(0, 7);
  const monthEnd = new Date(Date.parse(`${addMonths(month, 1)}-01`) - DAY_MS)
    .toISOString()
    .slice(0, 10);
  const from = query.from ?? `${month}-01`;
  const to = query.to ?? monthEnd;
  if (to < from) throw validationError('to', 'The end date cannot be before the start date');
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > MAX_RANGE_DAYS) {
    throw validationError('to', `Choose a range of at most ${MAX_RANGE_DAYS} days`);
  }
  return { from, to };
}

/** 150050 -> '1500.50'. Integer maths only, and no thousands separators so Excel reads a number. */
export const rupees = (paise: number): string =>
  `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;

export function studentsCsv(db: DbLike, today: string): string {
  const rows = db.select().from(students).orderBy(asc(students.admissionNo)).all();
  const batchNames = new Map(
    getStudentSummaries(
      db,
      rows.map((s) => s.id),
    ).map((s) => [s.id, s.batches.map((b) => b.name).join('; ')]),
  );
  const owed = outstandingByStudent(db, today);
  return toCsv(
    [
      'Admission No',
      'Name',
      'Status',
      'Batches',
      'Gender',
      'Date of Birth',
      'School',
      'Address',
      'Father',
      'Father Phone',
      'Mother',
      'Mother Phone',
      'Alternate Phone',
      'Primary Contact',
      'Joined On',
      'Outstanding (INR)',
      'Notes',
    ],
    rows.map((s) => [
      s.admissionNo,
      s.name,
      s.status,
      batchNames.get(s.id),
      s.gender,
      s.dob,
      s.school,
      s.address,
      s.fatherName,
      s.fatherPhone,
      s.motherName,
      s.motherPhone,
      s.altPhone,
      s.primaryContact,
      s.joinedOn,
      rupees(owed.get(s.id) ?? 0),
      s.notes,
    ]),
  );
}

/** Every payment received in the range, voided ones included and marked as such. */
export function paymentsCsv(db: DbLike, range: DateRange): string {
  const rows = db
    .select({ payment: payments, studentName: students.name, admissionNo: students.admissionNo })
    .from(payments)
    .innerJoin(students, eq(students.id, payments.studentId))
    .where(and(gte(payments.paidOn, range.from), lte(payments.paidOn, range.to)))
    .orderBy(asc(payments.paidOn), asc(payments.receiptNo))
    .all();
  return toCsv(
    [
      'Receipt No',
      'Student',
      'Admission No',
      'Paid On',
      'Amount (INR)',
      'Mode',
      'Reference',
      'Note',
      'Status',
      'Void Reason',
    ],
    rows.map(({ payment: p, studentName, admissionNo }) => [
      p.receiptNo,
      studentName,
      admissionNo,
      p.paidOn,
      rupees(p.amount),
      p.mode,
      p.reference,
      p.note,
      p.voidedAt ? 'Void' : 'Paid',
      p.voidReason,
    ]),
  );
}

const ATTENDANCE_LABEL = { P: 'Present', A: 'Absent', L: 'Late', E: 'Excused' } as const;

/** One row per student per session in the range, optionally for a single batch. */
export function attendanceCsv(db: DbLike, range: DateRange, batchId?: string): string {
  if (
    batchId &&
    !db.select({ id: batches.id }).from(batches).where(eq(batches.id, batchId)).get()
  ) {
    throw notFound('Batch not found');
  }
  const filters: (SQL | undefined)[] = [
    gte(attendanceSessions.date, range.from),
    lte(attendanceSessions.date, range.to),
    batchId ? eq(attendanceSessions.batchId, batchId) : undefined,
  ];
  const rows = db
    .select({
      date: attendanceSessions.date,
      batch: batches.name,
      slot: attendanceSessions.slot,
      title: attendanceSessions.title,
      admissionNo: students.admissionNo,
      name: students.name,
      status: attendanceMarks.status,
    })
    .from(attendanceMarks)
    .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceMarks.sessionId))
    .innerJoin(batches, eq(batches.id, attendanceSessions.batchId))
    .innerJoin(students, eq(students.id, attendanceMarks.studentId))
    .where(and(...filters))
    .orderBy(
      asc(attendanceSessions.date),
      asc(batches.name),
      asc(attendanceSessions.slot),
      asc(students.admissionNo),
    )
    .all();
  return toCsv(
    ['Date', 'Batch', 'Slot', 'Title', 'Admission No', 'Name', 'Status'],
    rows.map((r) => [
      r.date,
      r.batch,
      r.slot,
      r.title,
      r.admissionNo,
      r.name,
      ATTENDANCE_LABEL[r.status],
    ]),
  );
}

export const backupFilename = (today: string) => `iqra-backup-${today}.db`;

/**
 * A fresh, consistent copy of the whole database, read from a private temp directory that is
 * deleted as soon as the stream closes: fully read, cancelled by the client, or failed.
 * Audited once the copy exists, so a failed snapshot leaves no false 'downloaded' entry.
 */
export function openBackup(
  db: Db,
  sqlite: Sqlite,
  actor: AuthUser,
  today: string,
): { stream: Readable; size: number } {
  const dir = mkdtempSync(join(tmpdir(), 'iqra-backup-'));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    const path = join(dir, 'backup.db');
    snapshotDatabase(sqlite, path);
    const size = statSync(path).size;
    audit(db, actor, {
      action: 'backup.downloaded',
      entity: 'backup',
      summary: 'Downloaded a backup of the whole database',
      details: { filename: backupFilename(today), bytes: size },
    });
    const stream = createReadStream(path);
    stream.once('close', remove);
    return { stream, size };
  } catch (err) {
    remove();
    throw err;
  }
}
