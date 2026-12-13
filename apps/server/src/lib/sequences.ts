import { sql } from 'drizzle-orm';
import type { DbLike } from '../db/client';

/**
 * Atomically returns the next value of a named counter. Call it inside the same transaction
 * that uses the number: if that transaction rolls back, the increment rolls back too, so
 * numbers stay gap-free. SQLite has one writer, so two requests can never get the same value.
 */
export function nextSequence(db: DbLike, name: 'admission' | 'receipt'): number {
  const row = db.get<{ value: number }>(
    sql`UPDATE counters SET value = value + 1 WHERE name = ${name} RETURNING value`,
  );
  if (!row) throw new Error(`Unknown counter: ${name}`);
  return row.value;
}

export const formatAdmissionNo = (prefix: string, n: number): string =>
  `${prefix}${String(n).padStart(4, '0')}`;
export const formatReceiptNo = (prefix: string, n: number): string =>
  `${prefix}-${String(n).padStart(5, '0')}`;
