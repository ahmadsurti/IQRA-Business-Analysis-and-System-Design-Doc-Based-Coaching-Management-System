// The server formats numbers in apps/server/src/lib/sequences.ts, which the browser cannot import.
// Keep these two in step with formatReceiptNo / formatAdmissionNo there.
const clean = (prefix: string) => prefix.trim().toUpperCase();

export const receiptNoPreview = (prefix: string, n = 123): string =>
  `${clean(prefix)}-${String(n).padStart(5, '0')}`;

export const admissionNoPreview = (prefix: string, n = 42): string =>
  `${clean(prefix)}${String(n).padStart(4, '0')}`;

/** 1 -> "1st", 22 -> "22nd", 12 -> "12th" */
export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}
