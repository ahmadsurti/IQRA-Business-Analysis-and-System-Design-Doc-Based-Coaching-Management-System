/** All money in IQRA is an integer number of paise. Never use floats for money. */

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 150000 -> "₹1,500"; 150050 -> "₹1,500.50" */
export function formatINR(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}₹${abs % 100 === 0 ? inr.format(abs / 100) : inr2.format(abs / 100)}`;
}

/** "1,500" / "1500.5" -> 150050. Returns null for anything that is not a valid amount. */
export function parseRupees(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [rupees, fraction = ''] = cleaned.split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Paise -> editable rupee string for form inputs. 150000 -> "1500" */
export function paiseToInput(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}
