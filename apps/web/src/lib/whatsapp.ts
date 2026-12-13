import { formatDate, formatINR, periodLabel } from '@iqra/shared';

/** wa.me deep link: opens WhatsApp with the text pre-filled; a human taps Send. Indian numbers get +91. */
export function waLink(phone: string | null | undefined, text: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  const intl = digits.length === 10 ? `91${digits}` : digits;
  const q = `text=${encodeURIComponent(text)}`;
  return intl ? `https://wa.me/${intl}?${q}` : `https://wa.me/?${q}`;
}

export const waMessages = {
  feeReminder(o: {
    parent: string | null;
    student: string;
    outstanding: number;
    overdueMonths: number;
    oldestOverdueOn: string | null;
    institute: string;
    upiId?: string | null;
  }): string {
    const greet = o.parent ? `Dear ${o.parent},` : 'Dear Parent,';
    const since = o.oldestOverdueOn ? ` (pending since ${formatDate(o.oldestOverdueOn)})` : '';
    const months =
      o.overdueMonths > 0 ? ` for ${o.overdueMonths} month${o.overdueMonths > 1 ? 's' : ''}` : '';
    const pay = o.upiId ? `\nYou can pay by UPI to ${o.upiId}.` : '';
    return `${greet}\nThis is a gentle reminder from ${o.institute}: the fee of ${o.student} is pending${months}${since}.\nOutstanding: ${formatINR(o.outstanding)}.${pay}\nPlease ignore this if you have already paid. Thank you!`;
  },
  receipt(o: {
    parent: string | null;
    student: string;
    receiptNo: string;
    amount: number;
    paidOn: string;
    coveredLabels: string[];
    outstanding: number;
    institute: string;
  }): string {
    const greet = o.parent ? `Dear ${o.parent},` : 'Dear Parent,';
    const covered = o.coveredLabels.length ? `\nCovers: ${o.coveredLabels.join(', ')}.` : '';
    const due =
      o.outstanding > 0
        ? `\nBalance due: ${formatINR(o.outstanding)}.`
        : '\nNo balance due. Thank you!';
    return `${greet}\n${o.institute} received ${formatINR(o.amount)} on ${formatDate(o.paidOn)} for ${o.student}.\nReceipt no: ${o.receiptNo}.${covered}${due}`;
  },
  absent(o: {
    parent: string | null;
    student: string;
    date: string;
    batch: string;
    institute: string;
  }): string {
    const greet = o.parent ? `Dear ${o.parent},` : 'Dear Parent,';
    return `${greet}\n${o.student} was absent from ${o.batch} on ${formatDate(o.date)}. If this was unexpected, please let us know.\n— ${o.institute}`;
  },
  credentials(o: {
    student: string;
    loginId: string;
    tempPassword: string;
    institute: string;
    url: string;
  }): string {
    return `Welcome to ${o.institute}!\nApp: ${o.url}\nLogin ID: ${o.loginId}\nTemporary password: ${o.tempPassword}\n(${o.student}) You will be asked to set your own password on first login.`;
  },
  periodList: (periods: string[]) => periods.map(periodLabel).join(', '),
};
