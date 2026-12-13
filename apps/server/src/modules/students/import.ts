import {
  type ImportPreview,
  type ImportPreviewRow,
  type ImportResult,
  importRowSchema,
} from '@iqra/shared';
import type { Db, DbLike } from '../../db/client';
import { students } from '../../db/schema';
import { HttpError } from '../../lib/errors';
import { listBatches } from '../academics/service';
import { prepareCredentials } from '../users/service';
import { type Actor, createStudentInTx, type NewStudent } from './service';
import { getStudentSummaries } from './summary';

/** The CSV columns from docs/API.md. The web app maps them to `importRowSchema` (rupees to paise). */
const TEMPLATE_HEADER =
  'name,batch,father_name,father_phone,mother_name,mother_phone,alt_phone,monthly_fee,joined_on,gender,school,dob,address';

/** Header plus one realistic row, ready for Excel (the route adds the UTF-8 BOM). */
export const importTemplateCsv = (today: string): string =>
  `${TEMPLATE_HEADER}\r\n${[
    'Aarav Sharma',
    'Std 10 Evening',
    'Rajesh Sharma',
    '9876543210',
    'Sunita Sharma',
    '9876501234',
    '',
    '1500',
    today,
    'male',
    "St. Mary's High School",
    '2011-05-21',
    '"12 MG Road, Pune"',
  ].join(',')}\r\n`;

interface CheckedRow {
  preview: ImportPreviewRow;
  /** Set only when the row is valid. */
  student: NewStudent | null;
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const snakeCase = (path: string): string => path.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const dupKey = (name: string, phone: string): string =>
  `${name.replace(/\s+/g, ' ').toLowerCase()}|${phone}`;

/**
 * Validates every row exactly as a commit would, without writing anything. Preview and commit
 * share this, so a row the preview calls fine can only fail at commit if the data changed.
 */
function checkRows(db: DbLike, rawRows: unknown[]): CheckedRow[] {
  const batchIds = new Map(
    listBatches(db, { active: true }).map((b) => [b.name.toLowerCase(), b.id]),
  );

  // "name|phone" -> who already has it: an existing student or an earlier row in this file.
  const seen = new Map<string, string>();
  for (const s of db.select().from(students).all()) {
    for (const phone of [s.fatherPhone, s.motherPhone, s.altPhone]) {
      if (phone && !seen.has(dupKey(s.name, phone))) {
        seen.set(dupKey(s.name, phone), `${s.name} (${s.admissionNo})`);
      }
    }
  }

  return rawRows.map((raw, i) => {
    const row = i + 1;
    const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const preview: ImportPreviewRow = {
      row,
      ok: false,
      errors: [],
      warnings: [],
      name: str(record.name),
      batch: str(record.batch),
    };

    const parsed = importRowSchema.safeParse(raw);
    if (!parsed.success) {
      preview.errors = parsed.error.issues.map((issue) => {
        const column = snakeCase(issue.path.join('.'));
        return column ? `${column}: ${issue.message}` : issue.message;
      });
      return { preview, student: null };
    }

    const { batch, ...fields } = parsed.data;
    const batchId = batchIds.get(batch.toLowerCase());
    if (!batchId) preview.errors.push(`batch: No active batch named "${batch}" this year`);

    const keys = [fields.fatherPhone, fields.motherPhone, fields.altPhone]
      .filter((phone) => phone !== null)
      .map((phone) => dupKey(fields.name, phone));
    const match = keys.map((key) => seen.get(key)).find(Boolean);
    if (match) preview.warnings.push(`Possible duplicate: same name and phone as ${match}`);
    for (const key of keys) if (!seen.has(key)) seen.set(key, `row ${row}`);

    preview.ok = preview.errors.length === 0;
    return {
      preview,
      student: batchId ? { ...fields, batchId, primaryContact: 'father', notes: null } : null,
    };
  });
}

export function previewImport(db: DbLike, rows: unknown[]): ImportPreview {
  const previews = checkRows(db, rows).map((c) => c.preview);
  const errorCount = previews.filter((p) => !p.ok).length;
  return { rows: previews, okCount: previews.length - errorCount, errorCount };
}

/**
 * All-or-nothing. Nothing is hashed, numbered or written unless every row is valid; the
 * transaction then rolls back everything (admission numbers included) if any insert fails.
 */
export async function commitImport(
  db: Db,
  actor: Actor,
  rows: unknown[],
  now: Date,
): Promise<ImportResult> {
  const checked = checkRows(db, rows);
  const bad = checked.filter((c) => !c.preview.ok);
  if (bad.length > 0) {
    const fields = Object.fromEntries(
      bad.slice(0, 10).map(({ preview: p }) => [`row ${p.row}`, p.errors.join('; ')]),
    );
    const first = bad[0]!.preview;
    throw new HttpError(
      422,
      'IMPORT_INVALID',
      `${bad.length} row(s) have problems and nothing was imported. Row ${first.row}: ${first.errors[0]}`,
      fields,
    );
  }

  const prepared = await Promise.all(checked.map(() => prepareCredentials()));
  return db.transaction((tx) => {
    const made = checked.map((c, i) => createStudentInTx(tx, c.student!, prepared[i]!, actor, now));
    const summaries = new Map(
      getStudentSummaries(
        tx,
        made.map((m) => m.id),
      ).map((s) => [s.id, s]),
    );
    return {
      created: made.map((m) => ({ student: summaries.get(m.id)!, credentials: m.credentials })),
    };
  });
}
