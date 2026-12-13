import { addMonths, type FeeSummary, periodLabel } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import {
  ADVANCE_LABEL,
  allocate,
  type LedgerCharge,
  paidByCharge,
  paidOnProblem,
  settle,
} from '../src/modules/fees/ledger';
import { pickContact } from '../src/modules/students/contact';

const FEE = 150000;

const monthly = (period: string, amount = FEE, dueDay = 5): LedgerCharge => ({
  id: `m-${period}`,
  period,
  label: periodLabel(period),
  dueOn: `${period}-${String(dueDay).padStart(2, '0')}`,
  amount,
});
const run = (first: string, count: number, amount = FEE): LedgerCharge[] =>
  Array.from({ length: count }, (_, i) => monthly(addMonths(first, i), amount));
const oneOff = (id: string, dueOn: string, amount: number, label = 'Books'): LedgerCharge => ({
  id,
  period: null,
  label,
  dueOn,
  amount,
});

const TODAY = '2026-12-14';
const octToMar = run('2026-10', 6); // Oct, Nov, Dec due; Jan, Feb, Mar still in the future
const fullYear = run('2026-04', 12);

describe('settle: summary', () => {
  const cases: {
    name: string;
    charges: LedgerCharge[];
    paid: number;
    today?: string;
    expected: FeeSummary;
  }[] = [
    {
      name: 'nothing paid: everything due so far is overdue',
      charges: octToMar,
      paid: 0,
      expected: {
        totalCharged: 900000,
        dueToDate: 450000,
        paid: 0,
        outstanding: 450000,
        advance: 0,
        paidThrough: null,
        overdueMonths: 3,
        oldestOverdueOn: '2026-10-05',
        nextDue: { dueOn: '2026-10-05', label: 'Oct 2026', remaining: FEE },
      },
    },
    {
      name: 'monthly payer who has paid October only',
      charges: octToMar,
      paid: FEE,
      expected: {
        totalCharged: 900000,
        dueToDate: 450000,
        paid: FEE,
        outstanding: 300000,
        advance: 0,
        paidThrough: '2026-10',
        overdueMonths: 2,
        oldestOverdueOn: '2026-11-05',
        nextDue: { dueOn: '2026-11-05', label: 'Nov 2026', remaining: FEE },
      },
    },
    {
      name: 'pays three months at once',
      charges: octToMar,
      paid: 3 * FEE,
      expected: {
        totalCharged: 900000,
        dueToDate: 450000,
        paid: 450000,
        outstanding: 0,
        advance: 0,
        paidThrough: '2026-12',
        overdueMonths: 0,
        oldestOverdueOn: null,
        nextDue: { dueOn: '2027-01-05', label: 'Jan 2027', remaining: FEE },
      },
    },
    {
      name: 'pays the whole year up front',
      charges: fullYear,
      paid: 12 * FEE,
      expected: {
        totalCharged: 1800000,
        dueToDate: 9 * FEE,
        paid: 1800000,
        outstanding: 0,
        advance: 3 * FEE,
        paidThrough: '2027-03',
        overdueMonths: 0,
        oldestOverdueOn: null,
        nextDue: null,
      },
    },
    {
      name: 'partial payment leaves the month partial and overdue',
      charges: run('2026-10', 3),
      paid: 100000,
      expected: {
        totalCharged: 450000,
        dueToDate: 450000,
        paid: 100000,
        outstanding: 350000,
        advance: 0,
        paidThrough: null,
        overdueMonths: 3,
        oldestOverdueOn: '2026-10-05',
        nextDue: { dueOn: '2026-10-05', label: 'Oct 2026', remaining: 50000 },
      },
    },
    {
      name: 'overpayment beyond every charge is advance',
      charges: run('2026-10', 3),
      paid: 500000,
      expected: {
        totalCharged: 450000,
        dueToDate: 450000,
        paid: 500000,
        outstanding: 0,
        advance: 50000,
        paidThrough: '2026-12',
        overdueMonths: 0,
        oldestOverdueOn: null,
        nextDue: null,
      },
    },
    {
      name: 'no charges and no payments',
      charges: [],
      paid: 0,
      expected: {
        totalCharged: 0,
        dueToDate: 0,
        paid: 0,
        outstanding: 0,
        advance: 0,
        paidThrough: null,
        overdueMonths: 0,
        oldestOverdueOn: null,
        nextDue: null,
      },
    },
    {
      name: 'no charges but money received',
      charges: [],
      paid: 70000,
      expected: {
        totalCharged: 0,
        dueToDate: 0,
        paid: 70000,
        outstanding: 0,
        advance: 70000,
        paidThrough: null,
        overdueMonths: 0,
        oldestOverdueOn: null,
        nextDue: null,
      },
    },
    {
      name: 'paidThrough stops at a partially paid month',
      charges: octToMar,
      paid: FEE + 1,
      expected: {
        totalCharged: 900000,
        dueToDate: 450000,
        paid: FEE + 1,
        outstanding: 450000 - FEE - 1,
        advance: 0,
        paidThrough: '2026-10',
        overdueMonths: 2,
        oldestOverdueOn: '2026-11-05',
        nextDue: { dueOn: '2026-11-05', label: 'Nov 2026', remaining: FEE - 1 },
      },
    },
    {
      name: 'only future charges: nothing is due yet',
      charges: run('2027-01', 3),
      paid: 0,
      expected: {
        totalCharged: 450000,
        dueToDate: 0,
        paid: 0,
        outstanding: 0,
        advance: 0,
        paidThrough: null,
        overdueMonths: 0,
        oldestOverdueOn: null,
        nextDue: { dueOn: '2027-01-05', label: 'Jan 2027', remaining: FEE },
      },
    },
  ];

  it.each(cases)('$name', ({ charges, paid, today = TODAY, expected }) => {
    expect(settle(charges, paid, today).summary).toEqual(expected);
  });

  it('fills lines oldest first and labels them paid / partial / unpaid', () => {
    const { lines } = settle(run('2026-10', 3), 200000, TODAY);
    expect(lines.map((l) => [l.label, l.paid, l.remaining, l.status])).toEqual([
      ['Oct 2026', 150000, 0, 'paid'],
      ['Nov 2026', 50000, 100000, 'partial'],
      ['Dec 2026', 0, 150000, 'unpaid'],
    ]);
    expect(lines.map((l) => l.overdue)).toEqual([false, true, true]);
  });

  it('copies charge fields onto the line', () => {
    const [line] = settle([monthly('2026-10', 99900)], 0, TODAY).lines;
    expect(line).toEqual({
      chargeId: 'm-2026-10',
      period: '2026-10',
      label: 'Oct 2026',
      dueOn: '2026-10-05',
      amount: 99900,
      paid: 0,
      remaining: 99900,
      status: 'unpaid',
      overdue: true,
    });
  });
});

describe('settle: today boundary', () => {
  const charge = [monthly('2026-12')]; // due 2026-12-05

  it('a charge due today is due but not yet overdue', () => {
    const { lines, summary } = settle(charge, 0, '2026-12-05');
    expect(lines[0]!.overdue).toBe(false);
    expect(summary).toMatchObject({
      dueToDate: FEE,
      outstanding: FEE,
      overdueMonths: 0,
      oldestOverdueOn: null,
    });
    expect(summary.nextDue).toEqual({ dueOn: '2026-12-05', label: 'Dec 2026', remaining: FEE });
  });

  it('is overdue from the next day', () => {
    const { lines, summary } = settle(charge, 0, '2026-12-06');
    expect(lines[0]!.overdue).toBe(true);
    expect(summary).toMatchObject({ overdueMonths: 1, oldestOverdueOn: '2026-12-05' });
  });

  it('is not due the day before', () => {
    const { lines, summary } = settle(charge, 0, '2026-12-04');
    expect(lines[0]!.overdue).toBe(false);
    expect(summary).toMatchObject({ dueToDate: 0, outstanding: 0, overdueMonths: 0 });
  });

  it('a paid charge is never overdue', () => {
    expect(settle(charge, FEE, '2027-01-01').lines[0]!.overdue).toBe(false);
  });
});

describe('settle: one-off charges mixed with monthly', () => {
  const charges = [
    monthly('2026-10'),
    monthly('2026-11'),
    oneOff('books', '2026-11-20', 50000),
    monthly('2026-12'),
  ];

  it('orders by due date, so the one-off sits between November and December', () => {
    expect(settle(charges, 0, TODAY).lines.map((l) => l.label)).toEqual([
      'Oct 2026',
      'Nov 2026',
      'Books',
      'Dec 2026',
    ]);
  });

  it.each([
    { paid: 2 * FEE, paidThrough: '2026-11', next: 'Books', remaining: 50000 },
    { paid: 2 * FEE + 20000, paidThrough: '2026-11', next: 'Books', remaining: 30000 },
    { paid: 2 * FEE + 50000, paidThrough: '2026-11', next: 'Dec 2026', remaining: FEE },
    { paid: 3 * FEE + 50000, paidThrough: '2026-12', next: null, remaining: 0 },
  ])(
    'paid $paid: paidThrough $paidThrough, next $next',
    ({ paid, paidThrough, next, remaining }) => {
      const { summary } = settle(charges, paid, TODAY);
      expect(summary.paidThrough).toBe(paidThrough);
      expect(summary.nextDue?.label ?? null).toBe(next);
      expect(summary.nextDue?.remaining ?? 0).toBe(remaining);
    },
  );

  it('an unpaid one-off before the first month blocks paidThrough', () => {
    const early = [oneOff('admission', '2026-10-01', 100000, 'Admission'), monthly('2026-10')];
    expect(settle(early, FEE, TODAY).summary.paidThrough).toBeNull();
    expect(settle(early, FEE + 100000, TODAY).summary.paidThrough).toBe('2026-10');
  });

  it('puts a one-off after the monthly fee that falls due the same day', () => {
    const sameDay = [oneOff('fine', '2026-12-05', 10000, 'Late fine'), monthly('2026-12')];
    expect(settle(sameDay, 0, TODAY).lines.map((l) => l.label)).toEqual(['Dec 2026', 'Late fine']);
  });
});

describe('settle: ordering and purity', () => {
  const charges = [
    ...octToMar,
    oneOff('books', '2026-11-20', 50000),
    oneOff('fine', '2026-12-05', 10000, 'Fine'),
  ];

  it('gives the same answer for any input order', () => {
    const expected = settle(charges, 400000, TODAY);
    const reversed = [...charges].reverse();
    const rotated = [...charges.slice(3), ...charges.slice(0, 3)];
    const interleaved = [
      ...charges.filter((_, i) => i % 2 === 0),
      ...charges.filter((_, i) => i % 2),
    ];
    for (const input of [reversed, rotated, interleaved]) {
      expect(settle(input, 400000, TODAY)).toEqual(expected);
    }
  });

  it('breaks full ties on id so the order is deterministic', () => {
    const a = { ...monthly('2026-12'), id: 'a' };
    const b = { ...monthly('2026-12'), id: 'b' };
    expect(settle([b, a], 0, TODAY).lines.map((l) => l.chargeId)).toEqual(['a', 'b']);
    expect(settle([a, b], 0, TODAY).lines.map((l) => l.chargeId)).toEqual(['a', 'b']);
  });

  it('does not modify its input', () => {
    const input = [...charges].reverse();
    const snapshot = structuredClone(input);
    settle(input, 123456, TODAY);
    allocate(input, 1000, 5000, TODAY);
    expect(input).toEqual(snapshot);
  });

  it('settled lines always add up to the money received, capped by the charges', () => {
    for (const paid of [0, 1, 150000, 150001, 449999, 450000, 999999, 5_000_000]) {
      const { lines, summary } = settle(charges, paid, TODAY);
      const applied = lines.reduce((sum, l) => sum + l.paid, 0);
      expect(applied).toBe(Math.min(paid, summary.totalCharged));
      expect(lines.every((l) => l.paid + l.remaining === l.amount)).toBe(true);
    }
  });

  it('outstanding equals the remaining balance of the charges that are due', () => {
    for (const paid of [0, 70000, 150000, 330000, 450000, 900000]) {
      const { lines, summary } = settle(charges, paid, TODAY);
      const dueRemaining = lines
        .filter((l) => l.dueOn <= TODAY)
        .reduce((s, l) => s + l.remaining, 0);
      expect(summary.outstanding).toBe(dueRemaining);
    }
  });
});

describe('paidByCharge', () => {
  it('gives each charge the part of the pool the oldest-first rule assigns it', () => {
    const paid = paidByCharge([...run('2026-10', 3)].reverse(), 200000);
    expect([...paid]).toEqual([
      ['m-2026-10', 150000],
      ['m-2026-11', 50000],
      ['m-2026-12', 0],
    ]);
  });
});

describe('allocate: what a new payment covered', () => {
  const charges = run('2026-10', 3);
  const cases: {
    name: string;
    charges?: LedgerCharge[];
    before: number;
    amount: number;
    expected: { label: string; amount: number }[];
  }[] = [
    {
      name: 'exactly one month',
      before: 0,
      amount: FEE,
      expected: [{ label: 'Oct 2026', amount: FEE }],
    },
    {
      name: 'less than a month is marked part',
      before: 0,
      amount: 100000,
      expected: [{ label: 'Oct 2026 (part)', amount: 100000 }],
    },
    {
      name: 'the rest of a part-paid month completes it',
      before: 100000,
      amount: 50000,
      expected: [{ label: 'Oct 2026', amount: 50000 }],
    },
    {
      name: 'finishes one month and starts the next',
      before: 100000,
      amount: 100000,
      expected: [
        { label: 'Oct 2026', amount: 50000 },
        { label: 'Nov 2026 (part)', amount: 50000 },
      ],
    },
    {
      name: 'three months at once',
      before: 0,
      amount: 450000,
      expected: [
        { label: 'Oct 2026', amount: FEE },
        { label: 'Nov 2026', amount: FEE },
        { label: 'Dec 2026', amount: FEE },
      ],
    },
    {
      name: 'money beyond every charge is advance',
      before: 450000,
      amount: 30000,
      expected: [{ label: ADVANCE_LABEL, amount: 30000 }],
    },
    {
      name: 'straddles the last charge and advance',
      before: 400000,
      amount: 100000,
      expected: [
        { label: 'Dec 2026', amount: 50000 },
        { label: ADVANCE_LABEL, amount: 50000 },
      ],
    },
    {
      name: 'only the increase counts when advance already exists',
      before: 500000,
      amount: 20000,
      expected: [{ label: ADVANCE_LABEL, amount: 20000 }],
    },
    {
      name: 'no charges at all: everything is advance',
      charges: [],
      before: 0,
      amount: 12345,
      expected: [{ label: ADVANCE_LABEL, amount: 12345 }],
    },
    {
      name: 'follows due-date order across a one-off charge',
      charges: [monthly('2026-10'), oneOff('books', '2026-10-20', 50000), monthly('2026-11')],
      before: FEE,
      amount: 100000,
      expected: [
        { label: 'Books', amount: 50000 },
        { label: 'Nov 2026 (part)', amount: 50000 },
      ],
    },
  ];

  it.each(cases)('$name', ({ charges: input = charges, before, amount, expected }) => {
    expect(allocate(input, before, amount, TODAY)).toEqual(expected);
  });

  it('always adds up exactly to the payment', () => {
    const withOneOff = [...charges, oneOff('books', '2026-11-20', 33333)];
    for (const set of [charges, withOneOff, [], run('2026-10', 6)]) {
      for (const before of [0, 1, 99999, 150000, 150001, 449999, 450000, 450001, 483333, 900000]) {
        for (const amount of [1, 50000, 150000, 300000, 450000, 1_000_000]) {
          const total = allocate(set, before, amount, TODAY).reduce((s, a) => s + a.amount, 0);
          expect(total).toBe(amount);
        }
      }
    }
  });

  it('replaying a sequence of payments reproduces the settled ledger', () => {
    const payments = [70000, 100000, 280000, 30000, 100000];
    const covered = new Map<string, number>();
    let before = 0;
    for (const amount of payments) {
      for (const a of allocate(charges, before, amount, TODAY)) {
        const label = a.label.replace(/ \(part\)$/, '');
        covered.set(label, (covered.get(label) ?? 0) + a.amount);
      }
      before += amount;
    }
    const { lines, summary } = settle(charges, before, TODAY);
    for (const line of lines) expect(covered.get(line.label)).toBe(line.paid);
    expect(covered.get(ADVANCE_LABEL)).toBe(summary.paid - summary.totalCharged);
  });

  it('ignores the order charges are supplied in', () => {
    const shuffled = [charges[2]!, charges[0]!, charges[1]!];
    expect(allocate(shuffled, 100000, 100000, TODAY)).toEqual(
      allocate(charges, 100000, 100000, TODAY),
    );
  });
});

describe('paidOnProblem', () => {
  it('accepts today and recent dates', () => {
    expect(paidOnProblem('2026-12-14', '2026-12-14')).toBeNull();
    expect(paidOnProblem('2026-01-01', '2026-12-14')).toBeNull();
  });

  it('rejects tomorrow', () => {
    expect(paidOnProblem('2026-12-15', '2026-12-14')).toMatch(/future/);
  });

  it('allows exactly 5 years back but not a day earlier', () => {
    expect(paidOnProblem('2021-12-14', '2026-12-14')).toBeNull();
    expect(paidOnProblem('2021-12-13', '2026-12-14')).toMatch(/5 years/);
  });

  it('handles a leap day as today', () => {
    expect(paidOnProblem('2023-03-01', '2028-02-29')).toBeNull();
    expect(paidOnProblem('2023-02-28', '2028-02-29')).toMatch(/5 years/);
  });
});

describe('pickContact', () => {
  const base = {
    primaryContact: 'father' as const,
    fatherName: 'Imran',
    fatherPhone: '9876543210',
    motherName: 'Sana',
    motherPhone: '9123456780',
    altPhone: '9000000009',
  };

  it('uses the primary contact parent', () => {
    expect(pickContact(base)).toEqual({ name: 'Imran', phone: '9876543210' });
    expect(pickContact({ ...base, primaryContact: 'mother' })).toEqual({
      name: 'Sana',
      phone: '9123456780',
    });
  });

  it('falls back to the other parent when the primary has no phone', () => {
    expect(pickContact({ ...base, fatherPhone: null })).toEqual({
      name: 'Sana',
      phone: '9123456780',
    });
    expect(pickContact({ ...base, primaryContact: 'mother', motherPhone: '' })).toEqual({
      name: 'Imran',
      phone: '9876543210',
    });
  });

  it('then falls back to the alternate number, which has no name', () => {
    expect(pickContact({ ...base, fatherPhone: null, motherPhone: null })).toEqual({
      name: null,
      phone: '9000000009',
    });
  });

  it('returns nothing when there is no number at all', () => {
    expect(pickContact({ ...base, fatherPhone: null, motherPhone: null, altPhone: null })).toEqual({
      name: null,
      phone: null,
    });
  });

  it('keeps a missing parent name as null rather than inventing one', () => {
    expect(pickContact({ ...base, fatherName: null })).toEqual({
      name: null,
      phone: '9876543210',
    });
  });
});
