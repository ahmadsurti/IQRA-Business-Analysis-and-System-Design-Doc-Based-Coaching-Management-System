import { formatDate, type PaymentAllocation, type PaymentMode, todayIST } from '@iqra/shared';

export const MODE_LABEL: Record<PaymentMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank transfer',
  cheque: 'Cheque',
  other: 'Other',
};

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', belowHundred(n % 100)]
    .filter(Boolean)
    .join(' ');
}

/** Indian grouping (crore, lakh, thousand). `n` is a positive integer below 1000 crore. */
function inWords(n: number): string {
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of [
    [10_000_000, 'Crore'],
    [100_000, 'Lakh'],
    [1000, 'Thousand'],
  ] as const) {
    const q = Math.floor(rest / size);
    if (q > 0) parts.push(`${belowThousand(q)} ${name}`);
    rest %= size;
  }
  if (rest > 0) parts.push(belowThousand(rest));
  return parts.join(' ');
}

/** 150000 -> "Rupees One Thousand Five Hundred Only". Paise are spelled out when present. */
export function amountInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const paiseText = p > 0 ? `${belowHundred(p)} Paise` : '';
  if (rupees === 0) return paiseText ? `${paiseText} Only` : 'Zero Only';
  return `Rupees ${inWords(rupees)}${paiseText ? ` and ${paiseText}` : ''} Only`;
}

export type AllocationKind = 'full' | 'part' | 'advance';
export interface AllocationLine {
  label: string;
  amount: number;
  kind: AllocationKind;
}

export const KIND_TEXT: Record<AllocationKind, string> = {
  full: 'Paid in full',
  part: 'Part payment',
  advance: 'Paid ahead, not yet billed',
};

const PART_SUFFIX = ' (part)';

/** The server snapshots labels like "Oct 2026", "Nov 2026 (part)" and "Advance (not yet billed)". */
export const describeAllocation = (items: readonly PaymentAllocation[]): AllocationLine[] =>
  items.map(({ label, amount }) => {
    if (label.startsWith('Advance')) return { label: 'Advance', amount, kind: 'advance' };
    return label.endsWith(PART_SUFFIX)
      ? { label: label.slice(0, -PART_SUFFIX.length), amount, kind: 'part' }
      : { label, amount, kind: 'full' };
  });

/** Labels of the charges a payment covered, for the WhatsApp receipt message. */
export const coveredLabels = (items: readonly AllocationLine[]): string[] =>
  items
    .filter((i) => i.kind !== 'advance')
    .map((i) => (i.kind === 'part' ? `${i.label} (part)` : i.label));

export const receiptFileName = (receiptNo: string): string =>
  `receipt-${receiptNo.replace(/[^A-Za-z0-9_-]+/g, '-')}.pdf`;

/** The IST calendar day of an instant (ISO, UTC): "13 Dec 2026". */
export const formatInstantDate = (iso: string): string => formatDate(todayIST(new Date(iso)));

/** An instant as "13 Dec 2026, 4:12 pm" in IST. India has no DST, so a fixed offset is exact. */
export function formatInstant(iso: string): string {
  const hhmm = new Date(new Date(iso).getTime() + 19_800_000).toISOString().slice(11, 16);
  const hour = Number(hhmm.slice(0, 2));
  return `${formatInstantDate(iso)}, ${hour % 12 || 12}:${hhmm.slice(3)} ${hour < 12 ? 'am' : 'pm'}`;
}
