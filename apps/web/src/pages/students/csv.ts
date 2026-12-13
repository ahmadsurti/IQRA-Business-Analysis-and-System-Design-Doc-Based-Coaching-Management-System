import { isValidDate, parseRupees, phoneSchema } from '@iqra/shared';
import Papa from 'papaparse';
import { type FieldKey, IMPORT_FIELDS, type ImportPayload, type Mapping } from './importFields';

/** `importSchema` accepts at most this many rows per request. */
export const MAX_ROWS = 500;

export class CsvError extends Error {}

export interface ParsedCsv {
  headers: string[];
  /** Non-blank data rows. `rowNo` is the spreadsheet row number: the header is row 1. */
  records: { rowNo: number; cells: string[] }[];
}

const isBlank = (cells: string[]) => cells.every((c) => c === '');

export function parseCsv(text: string): ParsedCsv {
  // Excel's "CSV UTF-8" starts with a byte-order mark that would otherwise glue itself to the first header.
  const result = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: false });
  const quoteError = result.errors.find((e) => e.type === 'Quotes');
  if (quoteError) {
    throw new CsvError(
      `A quote mark on row ${(quoteError.row ?? 0) + 1} is never closed. Check that row in your spreadsheet and save the file again.`,
    );
  }
  const rows = result.data.map((cells) => cells.map((c) => c.trim()));
  const headerAt = rows.findIndex((cells) => !isBlank(cells));
  if (headerAt < 0) throw new CsvError('This file is empty.');

  const records = rows
    .slice(headerAt + 1)
    .map((cells, i) => ({ rowNo: headerAt + i + 2, cells }))
    .filter((r) => !isBlank(r.cells));
  if (records.length === 0) {
    throw new CsvError('This file has a header row but no students below it.');
  }
  if (records.length > MAX_ROWS) {
    throw new CsvError(
      `This file has ${records.length} students. IQRA imports up to ${MAX_ROWS} at a time, so split it into smaller files.`,
    );
  }
  return { headers: rows[headerAt] as string[], records };
}

// ---------------------------------------------------------------- column matching
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Header names that appear more than once (the first one is used by `autoMap`). */
export function duplicateHeaders(headers: string[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const h of headers) {
    const key = norm(h);
    if (!key) continue;
    if (seen.has(key)) dupes.add(h);
    seen.add(key);
  }
  return [...dupes];
}

/** Case, spaces and punctuation do not matter: "Father Phone", "father-phone" and "FATHER_PHONE" all match. */
export function autoMap(headers: string[]): Mapping {
  const mapping = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, null])) as Mapping;
  const keys = headers.map(norm);
  const taken = new Set<number>();
  const claim = (names: (f: (typeof IMPORT_FIELDS)[number]) => readonly string[]) => {
    for (const f of IMPORT_FIELDS) {
      if (mapping[f.key] !== null) continue;
      const wanted = names(f);
      const at = keys.findIndex((k, i) => !taken.has(i) && wanted.includes(k));
      if (at >= 0) {
        mapping[f.key] = at;
        taken.add(at);
      }
    }
  };
  // Exact template names first, so a loose "phone" column never steals a field that has its own column.
  claim((f) => [norm(f.column)]);
  claim((f) => f.aliases);
  return mapping;
}

/** Why the import cannot continue with this mapping, or null when it can. */
export function mappingProblem(mapping: Mapping): string | null {
  if (mapping.name === null) return 'Choose the column that has the student name.';
  if (mapping.batch === null) return 'Choose the column that has the batch.';
  if (mapping.fatherPhone === null && mapping.motherPhone === null && mapping.altPhone === null) {
    return 'Choose at least one column with a parent phone number.';
  }
  return null;
}

// ---------------------------------------------------------------- cell conversion
const GENDERS: Record<string, string> = {
  m: 'male',
  male: 'male',
  boy: 'male',
  f: 'female',
  female: 'female',
  girl: 'female',
  o: 'other',
  other: 'other',
};

/** Excel rewrites 2026-04-05 as 5/4/2026. Indian files are day-first, so accept DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY. */
export function normaliseDate(raw: string): string {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
  if (!m) return raw;
  const iso = `${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`;
  return isValidDate(iso) ? iso : raw;
}

interface Converted {
  value: string | number | null;
  problem?: string;
}

function convert(key: FieldKey, raw: string): Converted {
  switch (key) {
    case 'fatherPhone':
    case 'motherPhone':
    case 'altPhone': {
      // Same normalisation as the API ("+91 98765 43210" -> "9876543210"); a bad number is left for the server to report.
      const phone = phoneSchema.safeParse(raw);
      return { value: phone.success ? phone.data : raw };
    }
    case 'monthlyFee': {
      if (raw === '') return { value: null };
      const paise = parseRupees(raw);
      return paise === null
        ? { value: null, problem: `"${raw}" is not an amount. Use digits only, like 1500.` }
        : { value: paise };
    }
    case 'joinedOn':
    case 'dob': {
      const date = normaliseDate(raw);
      return raw !== '' && !isValidDate(date)
        ? { value: null, problem: `"${raw}" is not a date. Use DD/MM/YYYY, like 05/04/2026.` }
        : { value: date };
    }
    case 'gender': {
      const gender = GENDERS[raw.toLowerCase()];
      return raw !== '' && !gender
        ? { value: null, problem: `"${raw}" is not recognised. Use male, female or other.` }
        : { value: gender ?? '' };
    }
    default:
      return { value: raw };
  }
}

export interface PreparedRow {
  rowNo: number;
  payload: ImportPayload;
  /** Things the API cannot see because the cell was turned into null (an unreadable fee or date). */
  problems: string[];
}

/** Applies the column mapping: one payload per CSV row, ready to POST. Unmapped fields are left out. */
export function prepareRows(parsed: ParsedCsv, mapping: Mapping): PreparedRow[] {
  return parsed.records.map(({ rowNo, cells }) => {
    const payload: ImportPayload = {};
    const problems: string[] = [];
    for (const f of IMPORT_FIELDS) {
      const column = mapping[f.key];
      if (column === null) continue;
      const { value, problem } = convert(f.key, cells[column] ?? '');
      payload[f.key] = value;
      if (problem) problems.push(`${f.column}: ${problem}`);
    }
    return { rowNo, payload, problems };
  });
}
