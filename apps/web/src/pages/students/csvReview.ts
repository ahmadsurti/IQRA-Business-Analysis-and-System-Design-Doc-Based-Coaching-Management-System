import type { ImportPreview, ImportResult } from '@iqra/shared';
import Papa from 'papaparse';
import type { ParsedCsv, PreparedRow } from './csv';
import { IMPORT_FIELDS, type ImportPayload } from './importFields';

// ---------------------------------------------------------------- preview
export interface ReviewRow {
  rowNo: number;
  name: string;
  batch: string;
  ok: boolean;
  errors: string[];
  warnings: string[];
  payload: ImportPayload;
}

/** "father_phone: Enter a 10-digit mobile number" -> "Father's phone: Enter a 10-digit mobile number". */
export function humanise(message: string): string {
  for (const f of IMPORT_FIELDS) {
    if (message.startsWith(`${f.column}: `))
      return `${f.label}: ${message.slice(f.column.length + 2)}`;
  }
  return message;
}

/** Joins the server's verdict (same order as the rows we sent) with the problems found before sending. */
export function reviewRows(prepared: PreparedRow[], preview: ImportPreview): ReviewRow[] {
  return prepared.map((p, i) => {
    const server = preview.rows[i];
    const errors = [...p.problems, ...(server?.errors ?? [])].map(humanise);
    return {
      rowNo: p.rowNo,
      name: server?.name ?? '',
      batch: server?.batch ?? '',
      ok: Boolean(server?.ok) && errors.length === 0,
      errors,
      warnings: server?.warnings ?? [],
      payload: p.payload,
    };
  });
}

export interface ReviewTally {
  /** Valid and not flagged. */
  ready: number;
  /** Valid, but the server says the student may already exist. */
  duplicates: number;
  /** Not importable until fixed. */
  bad: number;
}

export function tally(review: ReviewRow[]): ReviewTally {
  const bad = review.filter((r) => !r.ok).length;
  const duplicates = review.filter((r) => r.ok && r.warnings.length > 0).length;
  return { ready: review.length - bad - duplicates, duplicates, bad };
}

/**
 * The rows to commit. Possible duplicates are left out unless asked for: importing the same file
 * twice must not admit everyone a second time.
 */
export const importable = (review: ReviewRow[], withDuplicates: boolean): ReviewRow[] =>
  review.filter((r) => r.ok && (withDuplicates || r.warnings.length === 0));

// ---------------------------------------------------------------- CSV files we hand back
const toCsv = (rows: string[][]) => Papa.unparse(rows, { newline: '\r\n' });

/** Header plus two example rows. The batch cell is deliberately not a real batch, so leftover examples fail the preview instead of becoming students. */
export function templateCsv(today: string): string {
  const batch = 'Replace with your batch name';
  return toCsv([
    IMPORT_FIELDS.map((f) => f.column),
    [
      'Aarav Sharma',
      batch,
      'Rajesh Sharma',
      '9876543210',
      'Sunita Sharma',
      '9876501234',
      '',
      '1500',
      today,
      'male',
      "St Mary's High School",
      '2011-05-21',
      '12 MG Road, Pune',
    ],
    ['Diya Patel', batch, 'Kiran Patel', '9123456780', '', '', '', '', '', 'female', '', '', ''],
  ]);
}

/** The rows that need fixing, exactly as they were in the file, plus a `problems` column: fix and import again. */
export function problemsCsv(parsed: ParsedCsv, review: ReviewRow[]): string {
  const rows = review.flatMap((r, i) =>
    r.ok ? [] : [[...(parsed.records[i]?.cells ?? []), r.errors.join('; ')]],
  );
  return toCsv([[...parsed.headers, 'problems'], ...rows]);
}

export interface CreatedLogin {
  name: string;
  admissionNo: string;
  tempPassword: string;
  /** The phone to message: father, then mother, then the alternate number. */
  phone: string | null;
}

const text = (v: string | number | null | undefined) => (typeof v === 'string' ? v : '');

/** `result.created` comes back in the order the rows were sent. */
export function createdLogins(result: ImportResult, sent: ImportPayload[]): CreatedLogin[] {
  return result.created.map((c, i) => {
    const row = sent[i] ?? {};
    return {
      name: c.student.name,
      admissionNo: c.credentials.loginId,
      tempPassword: c.credentials.tempPassword,
      phone: text(row.fatherPhone) || text(row.motherPhone) || text(row.altPhone) || null,
    };
  });
}

export const credentialsCsv = (logins: CreatedLogin[]): string =>
  toCsv([
    ['name', 'login_id', 'temporary_password', 'parent_phone'],
    ...logins.map((l) => [l.name, l.admissionNo, l.tempPassword, l.phone ?? '']),
  ]);
