export type Cell = string | number | null | undefined;

/** Excel and Sheets run a text cell that starts with one of these as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One RFC 4180 field. Text that could be read as a formula gets a leading apostrophe. */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  // Numbers come from our own columns and are never formulas ('-5' as text still is).
  const text = typeof value === 'string' && FORMULA_START.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The BOM is what makes Excel read the file as UTF-8, so names and symbols survive. */
export const toCsv = (header: string[], rows: Cell[][]): string =>
  `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
