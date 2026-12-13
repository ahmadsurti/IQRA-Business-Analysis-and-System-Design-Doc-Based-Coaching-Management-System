import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attendanceMarks,
  attendanceSessions,
  auditLog,
  enrollments,
  students,
} from '../src/db/schema';
import { HttpError } from '../src/lib/errors';
import { newId } from '../src/lib/ids';
import { csvCell, toCsv } from '../src/modules/export/csv';
import { resolveRange, rupees } from '../src/modules/export/service';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

// ------------------------------------------------------------------ a reader to check the writer against
/** Minimal RFC 4180 reader, written separately from the writer so each checks the other. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) throw new Error('CSV does not end with CRLF');
  return out;
}

const BOM = '﻿';
const table = (csv: string) => {
  expect(csv.startsWith(BOM)).toBe(true);
  return parseCsv(csv.slice(1));
};

// ------------------------------------------------------------------ csv.ts
describe('csvCell', () => {
  it('writes plain values as they are and nothing for null or undefined', () => {
    expect(csvCell('Aisha Khan')).toBe('Aisha Khan');
    expect(csvCell('')).toBe('');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(12)).toBe('12');
    expect(csvCell('₹ 1,500 — मोहम्मद')).toBe('"₹ 1,500 — मोहम्मद"'); // has a comma
    expect(csvCell('₹ 1500 — मोहम्मद')).toBe('₹ 1500 — मोहम्मद');
  });

  it('quotes fields holding a comma, quote or line break, doubling inner quotes (RFC 4180)', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell('two\r\nlines')).toBe('"two\r\nlines"');
    expect(csvCell('lone\rcr')).toBe('"lone\rcr"');
    expect(csvCell('"')).toBe('""""');
    expect(csvCell("semi;colon and 'single' quotes")).toBe("semi;colon and 'single' quotes");
  });

  it.each(['=', '+', '-', '@', '\t', '\r'])(
    'defuses text starting with %j so a spreadsheet will not run it',
    (lead) => {
      const cell = csvCell(`${lead}1+1`);
      expect(cell.replace(/^"|"$/g, '').startsWith(`'${lead}`)).toBe(true);
    },
  );

  it('defuses real attack strings and still quotes them when needed', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('=HYPERLINK("http://evil.example","Click")')).toBe(
      `"'=HYPERLINK(""http://evil.example"",""Click"")"`,
    );
    expect(csvCell('+91 98765 43210')).toBe("'+91 98765 43210");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1:A9)')).toBe("'@SUM(A1:A9)");
    expect(csvCell('\t=1')).toBe("'\t=1");
    expect(csvCell('\r=1')).toBe(`"'\r=1"`);
  });

  it('leaves text alone when the dangerous character is not first', () => {
    for (const safe of ['a=b', 'x+y', 'a-b', 'me@example.com', ' =1+1', "'=1", '1500.00']) {
      expect(csvCell(safe)).toBe(safe);
    }
  });

  it('does not alter real numbers, but does defuse the same text as a string', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('-5')).toBe("'-5");
  });
});

describe('toCsv', () => {
  it('starts with a UTF-8 BOM, then the header, then CRLF-separated rows ending in CRLF', () => {
    const csv = toCsv(
      ['Name', 'Amount (INR)'],
      [
        ['Aisha', '1500.00'],
        ['Bilal', null],
      ],
    );
    expect(csv).toBe(`${BOM}Name,Amount (INR)\r\nAisha,1500.00\r\nBilal,\r\n`);
    expect(Buffer.from(csv).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });

  it('is just the header when there are no rows', () => {
    expect(toCsv(['A', 'B'], [])).toBe(`${BOM}A,B\r\n`);
  });

  it('round-trips awkward values through an independent reader', () => {
    const nasty = ['a,b', 'say "hi"', 'two\nlines', 'cr\r\nlf', '', ' padded ', '₹ मोहम्मद', '😀'];
    const parsed = table(toCsv(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'], [nasty, nasty]));
    expect(parsed).toEqual([['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'], nasty, nasty]);
  });
});

describe('rupees', () => {
  it('writes paise as plain two-decimal rupees', () => {
    expect(rupees(150000)).toBe('1500.00');
    expect(rupees(150050)).toBe('1500.50');
    expect(rupees(5)).toBe('0.05');
    expect(rupees(100)).toBe('1.00');
    expect(rupees(0)).toBe('0.00');
    expect(rupees(1_000_000_00)).toBe('1000000.00');
    expect(rupees(10_000_000_00)).toBe('10000000.00');
  });
});

// ------------------------------------------------------------------ range rules
describe('resolveRange', () => {
  const today = '2026-12-14';

  it('defaults to the current month', () => {
    expect(resolveRange({}, today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolveRange({}, '2027-02-10')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(resolveRange({}, '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(resolveRange({}, '2026-04-30')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
  });

  it('fills in whichever end is missing from the current month', () => {
    expect(resolveRange({ from: '2026-12-10' }, today)).toEqual({
      from: '2026-12-10',
      to: '2026-12-31',
    });
    expect(resolveRange({ to: '2026-12-20' }, today)).toEqual({
      from: '2026-12-01',
      to: '2026-12-20',
    });
  });

  it('accepts a single day and a full year, up to 366 days inclusive', () => {
    expect(resolveRange({ from: '2026-12-14', to: '2026-12-14' }, today)).toEqual({
      from: '2026-12-14',
      to: '2026-12-14',
    });
    expect(() => resolveRange({ from: '2026-01-01', to: '2027-01-01' }, today)).not.toThrow(); // 366 days
    expect(() => resolveRange({ from: '2028-01-01', to: '2028-12-31' }, today)).not.toThrow(); // leap year
  });

  const refusal = (query: { from?: string; to?: string }) => {
    try {
      resolveRange(query, today);
    } catch (err) {
      return err;
    }
    throw new Error('expected a refusal');
  };

  it('refuses more than 366 days and an end before the start, with 422 on `to`', () => {
    for (const query of [
      { from: '2026-01-01', to: '2027-01-02' }, // 367 days
      { from: '2025-01-01' }, // runs to the end of this month
      { from: '2026-12-15', to: '2026-12-14' },
      { from: '2027-01-05' }, // start after this month's end
    ]) {
      const err = refusal(query);
      expect(err).toBeInstanceOf(HttpError);
      expect(err).toMatchObject({ status: 422, code: 'VALIDATION' });
      expect((err as HttpError).fields).toHaveProperty('to');
    }
  });
});

// ------------------------------------------------------------------ the endpoints
const TODAY = '2026-12-14';

async function setup() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const evening = seedBatch(ctx, 'Std 10 Evening');
  const morning = seedBatch(ctx, 'Std 9 Morning');
  const aisha = await seedStudent(ctx, evening.id, { name: 'Aisha Khan', admissionNo: 'IQ0001' });
  const bilal = await seedStudent(ctx, evening.id, { name: 'Bilal Ahmed', admissionNo: 'IQ0002' });
  const chand = await seedStudent(ctx, morning.id, { name: 'Chand Bibi', admissionNo: 'IQ0003' });
  return { ctx, owner, staff, evening, morning, aisha, bilal, chand };
}

const CSV_ROUTES = [
  '/api/export/students.csv',
  '/api/export/payments.csv',
  '/api/export/attendance.csv',
];

const pay = (
  ctx: TestContext,
  cookie: string,
  studentId: string,
  amount: number,
  paidOn: string,
  extra: Record<string, unknown> = {},
) => ctx.http(cookie).post('/api/payments', { studentId, amount, paidOn, mode: 'cash', ...extra });

function addSession(
  ctx: TestContext,
  batchId: string,
  date: string,
  slot: number,
  title: string | null,
  marks: [string, 'P' | 'A' | 'L' | 'E'][],
) {
  const id = newId();
  ctx.db.insert(attendanceSessions).values({ id, batchId, date, slot, title }).run();
  for (const [studentId, status] of marks) {
    ctx.db.insert(attendanceMarks).values({ sessionId: id, studentId, status }).run();
  }
}

/** Raw GET: `Response.text()` drops a leading BOM, and the BOM is exactly what we must check. */
async function get(ctx: TestContext, cookie: string, path: string) {
  const res = await ctx.app.request(path, { headers: { cookie } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  const ok = res.status === 200;
  return {
    status: res.status,
    headers: res.headers,
    bytes,
    text,
    rows: ok ? table(text) : [],
    json: ok ? null : JSON.parse(text),
  };
}

describe('export: authorization', () => {
  it.each(CSV_ROUTES)(
    '%s is for the owner only: staff and family get 403, signed out 401',
    async (path) => {
      const { ctx, owner, staff, aisha } = await setup();
      expect((await ctx.http().get(path)).status).toBe(401);
      for (const who of [staff, aisha.family]) {
        const res = await ctx.http(who.cookie).get(path);
        expect(res.status).toBe(403);
        expect(res.json.error.code).toBe('FORBIDDEN');
      }
      expect((await ctx.http(owner.cookie).get(path)).status).toBe(200);
    },
  );

  it('serves no data, not even the header, to a refused caller', async () => {
    const { ctx, staff } = await setup();
    for (const path of CSV_ROUTES) {
      const res = await ctx.http(staff.cookie).get(path);
      expect(JSON.stringify(res.json)).not.toContain('Admission No');
      expect(res.headers.get('content-disposition')).toBeNull();
    }
  });

  it('blocks an owner who still has a temporary password', async () => {
    const { ctx, owner } = await setup();
    ctx.sqlite.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(owner.id);
    const res = await ctx.http(owner.cookie).get(CSV_ROUTES[0]!);
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});

describe('GET /export/students.csv', () => {
  it('sends a UTF-8 CSV attachment named for today (IST) that is never cached', async () => {
    const { ctx, owner } = await setup();
    const res = await get(ctx, owner.cookie, '/api/export/students.csv');
    expect(res.status).toBe(200);
    expect([...res.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM, for Excel
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="students-${TODAY}.csv"`,
    );
    expect(res.headers.get('cache-control')).toBe('no-store');

    // 00:30 IST on the 15th is still the 14th in UTC: the name follows IST.
    ctx.setNow('2026-12-14T19:00:00Z');
    expect(
      (await ctx.http(owner.cookie).get('/api/export/students.csv')).headers.get(
        'content-disposition',
      ),
    ).toBe('attachment; filename="students-2026-12-15.csv"');
  });

  it('lists every student, ordered by admission number, with one clear header row', async () => {
    const { ctx, owner, aisha, chand } = await setup();
    ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, chand.id)).run();
    ctx.db
      .update(students)
      .set({
        gender: 'female',
        dob: '2011-03-09',
        school: 'City School',
        address: '12 Main Road, Old Town',
        fatherName: 'Imran Khan',
        motherName: 'Sana Khan',
        motherPhone: '9123456780',
        altPhone: '9000011111',
        primaryContact: 'mother',
        notes: 'Needs front seat',
      })
      .where(eq(students.id, aisha.id))
      .run();

    const { rows } = await get(ctx, owner.cookie, '/api/export/students.csv');
    expect(rows[0]).toEqual([
      'Admission No',
      'Name',
      'Status',
      'Batches',
      'Gender',
      'Date of Birth',
      'School',
      'Address',
      'Father',
      'Father Phone',
      'Mother',
      'Mother Phone',
      'Alternate Phone',
      'Primary Contact',
      'Joined On',
      'Outstanding (INR)',
      'Notes',
    ]);
    expect(rows.slice(1)).toEqual([
      [
        'IQ0001',
        'Aisha Khan',
        'active',
        'Std 10 Evening',
        'female',
        '2011-03-09',
        'City School',
        '12 Main Road, Old Town',
        'Imran Khan',
        '9876543210',
        'Sana Khan',
        '9123456780',
        '9000011111',
        'mother',
        TODAY,
        '0.00',
        'Needs front seat',
      ],
      [
        'IQ0002',
        'Bilal Ahmed',
        'active',
        'Std 10 Evening',
        '',
        '',
        '',
        '',
        'Father',
        '9876543210',
        '',
        '',
        '',
        'father',
        TODAY,
        '0.00',
        '',
      ],
      [
        'IQ0003',
        'Chand Bibi',
        'inactive',
        'Std 9 Morning',
        '',
        '',
        '',
        '',
        'Father',
        '9876543210',
        '',
        '',
        '',
        'father',
        TODAY,
        '0.00',
        '',
      ],
    ]);
  });

  it('lists only active batches, joined with "; ", and none for a student who left', async () => {
    const { ctx, owner, morning, aisha, bilal } = await setup();
    ctx.db
      .insert(enrollments)
      .values({ id: newId(), studentId: aisha.id, batchId: morning.id, joinedOn: TODAY })
      .run();
    ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, bilal.id))
      .run();
    const { rows } = await get(ctx, owner.cookie, '/api/export/students.csv');
    const batchOf = (admissionNo: string) => rows.find((r) => r[0] === admissionNo)![3];
    expect(batchOf('IQ0001')).toBe('Std 10 Evening; Std 9 Morning');
    expect(batchOf('IQ0002')).toBe('');
  });

  it('shows what each family owes now, in plain rupees', async () => {
    const { ctx, owner, aisha, bilal } = await setup();
    await ctx.http(owner.cookie).put(`/api/students/${aisha.id}/fee-plan`, {
      monthlyFee: 150050,
      effectiveFrom: '2026-12',
    });
    await ctx.http(owner.cookie).put(`/api/students/${bilal.id}/fee-plan`, {
      monthlyFee: 120000,
      effectiveFrom: '2026-12',
    });
    expect((await pay(ctx, owner.cookie, bilal.id, 120000, '2026-12-10')).status).toBe(201);

    const { rows } = await get(ctx, owner.cookie, '/api/export/students.csv');
    const owed = Object.fromEntries(rows.slice(1).map((r) => [r[0], r[15]]));
    expect(owed).toEqual({ IQ0001: '1500.50', IQ0002: '0.00', IQ0003: '0.00' });
  });

  it('defuses formulas in free text and quotes awkward text so every row keeps its shape', async () => {
    const { ctx, owner, aisha, bilal } = await setup();
    ctx.db
      .update(students)
      .set({
        name: '=HYPERLINK("http://evil.example","Aisha")',
        address: '@SUM(A1:A9)',
        notes: '-2+3\nsecond line, with comma',
        fatherName: '+91 98765 43210',
      })
      .where(eq(students.id, aisha.id))
      .run();
    ctx.db.update(students).set({ name: 'D’Souza, "Bill"' }).where(eq(students.id, bilal.id)).run();

    const { rows } = await get(ctx, owner.cookie, '/api/export/students.csv');
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row).toHaveLength(17);
    const first = rows.find((r) => r[0] === 'IQ0001')!;
    expect(first[1]).toBe(`'=HYPERLINK("http://evil.example","Aisha")`);
    expect(first[7]).toBe("'@SUM(A1:A9)");
    expect(first[8]).toBe("'+91 98765 43210");
    expect(first[16]).toBe("'-2+3\nsecond line, with comma");
    expect(rows.find((r) => r[0] === 'IQ0002')![1]).toBe('D’Souza, "Bill"');
  });

  it('is just a header when there are no students', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const { rows } = await get(ctx, owner.cookie, '/api/export/students.csv');
    expect(rows).toHaveLength(1);
  });
});

describe('GET /export/payments.csv', () => {
  async function withPayments() {
    const s = await setup();
    const { ctx, owner, aisha, bilal } = s;
    ctx.setNow('2026-12-14T06:30:00Z');
    const ids: Record<string, string> = {};
    const record = async (
      key: string,
      student: { id: string },
      amount: number,
      paidOn: string,
      extra = {},
    ) => {
      const res = await pay(ctx, owner.cookie, student.id, amount, paidOn, extra);
      expect(res.status).toBe(201);
      ids[key] = res.json.payment.id;
    };
    await record('nov', aisha, 100000, '2026-11-30');
    await record('dec1', aisha, 150050, '2026-12-01', {
      mode: 'upi',
      reference: 'UPI-9981',
      note: 'Dec, "advance"',
    });
    await record('dec10', bilal, 500, '2026-12-10', { note: '=1+1' });
    await record('dec14', bilal, 120000, '2026-12-14', { mode: 'bank' });
    return { ...s, ids };
  }

  it('defaults to the current month and names the file for the range', async () => {
    const { ctx, owner } = await withPayments();
    const res = await get(ctx, owner.cookie, '/api/export/payments.csv');
    expect(res.status).toBe(200);
    expect([...res.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="payments-2026-12-01_to_2026-12-31.csv"',
    );
    const rows = res.rows;
    expect(rows[0]).toEqual([
      'Receipt No',
      'Student',
      'Admission No',
      'Paid On',
      'Amount (INR)',
      'Mode',
      'Reference',
      'Note',
      'Status',
      'Void Reason',
    ]);
    expect(rows.slice(1).map((r) => r[3])).toEqual(['2026-12-01', '2026-12-10', '2026-12-14']);
  });

  it('writes amounts as plain decimals and dates as YYYY-MM-DD', async () => {
    const { ctx, owner } = await withPayments();
    const { rows } = await get(ctx, owner.cookie, '/api/export/payments.csv');
    expect(rows.slice(1)).toEqual([
      [
        'IQRA-00002',
        'Aisha Khan',
        'IQ0001',
        '2026-12-01',
        '1500.50',
        'upi',
        'UPI-9981',
        'Dec, "advance"',
        'Paid',
        '',
      ],
      [
        'IQRA-00003',
        'Bilal Ahmed',
        'IQ0002',
        '2026-12-10',
        '5.00',
        'cash',
        '',
        "'=1+1",
        'Paid',
        '',
      ],
      ['IQRA-00004', 'Bilal Ahmed', 'IQ0002', '2026-12-14', '1200.00', 'bank', '', '', 'Paid', ''],
    ]);
  });

  it('includes voided payments, marked Void with the reason, and counts the rest as Paid', async () => {
    const { ctx, owner, ids } = await withPayments();
    const voided = await ctx.http(owner.cookie).post(`/api/payments/${ids.dec10}/void`, {
      reason: 'Wrong student, entered twice',
    });
    expect(voided.status).toBe(200);
    const { rows } = await get(ctx, owner.cookie, '/api/export/payments.csv');
    expect(rows.slice(1).map((r) => [r[0], r[8], r[9]])).toEqual([
      ['IQRA-00002', 'Paid', ''],
      ['IQRA-00003', 'Void', 'Wrong student, entered twice'],
      ['IQRA-00004', 'Paid', ''],
    ]);
    expect(rows[2]![4]).toBe('5.00'); // the amount stays, so totals can be reconciled
  });

  it('includes both ends of an explicit range and nothing outside it', async () => {
    const { ctx, owner } = await withPayments();
    const dates = async (query: string) =>
      (await get(ctx, owner.cookie, `/api/export/payments.csv${query}`)).rows
        .slice(1)
        .map((r) => r[3]);
    expect(await dates('?from=2026-11-30&to=2026-12-01')).toEqual(['2026-11-30', '2026-12-01']);
    expect(await dates('?from=2026-12-10&to=2026-12-10')).toEqual(['2026-12-10']);
    expect(await dates('?from=2026-12-02&to=2026-12-09')).toEqual([]);
    expect(await dates('?from=2026-11-01&to=2026-12-31')).toHaveLength(4);
    const named = await ctx
      .http(owner.cookie)
      .get('/api/export/payments.csv?from=2026-11-01&to=2026-11-30');
    expect(named.headers.get('content-disposition')).toBe(
      'attachment; filename="payments-2026-11-01_to_2026-11-30.csv"',
    );
  });

  it('treats a cleared filter (empty value) as not set, and fills the rest from this month', async () => {
    const { ctx, owner } = await withPayments();
    const blank = await get(ctx, owner.cookie, '/api/export/payments.csv?from=&to=');
    expect(blank.rows).toHaveLength(4);
    const onlyFrom = await get(ctx, owner.cookie, '/api/export/payments.csv?from=2026-12-10');
    expect(onlyFrom.rows.slice(1).map((r) => r[3])).toEqual(['2026-12-10', '2026-12-14']);
    const onlyTo = await get(ctx, owner.cookie, '/api/export/payments.csv?to=2026-12-01');
    expect(onlyTo.rows.slice(1).map((r) => r[3])).toEqual(['2026-12-01']);
  });

  it('rejects bad dates, a backwards range and more than 366 days with 422', async () => {
    const { ctx, owner } = await withPayments();
    const http = ctx.http(owner.cookie);
    for (const query of [
      '?from=2026-13-01',
      '?from=2026-02-30',
      '?from=yesterday',
      '?to=14/12/2026',
      '?from=2026-12-15&to=2026-12-14',
      '?from=2026-01-01&to=2027-01-02',
      '?from=2020-01-01',
    ]) {
      const res = await http.get(`/api/export/payments.csv${query}`);
      expect(res.status, query).toBe(422);
      expect(res.json.error.code).toBe('VALIDATION');
    }
    expect((await http.get('/api/export/payments.csv?from=2026-01-01&to=2027-01-01')).status).toBe(
      200,
    );
  });

  it('is just a header when nothing was paid in the range', async () => {
    const { ctx, owner } = await withPayments();
    const { rows } = await get(
      ctx,
      owner.cookie,
      '/api/export/payments.csv?from=2026-06-01&to=2026-06-30',
    );
    expect(rows).toHaveLength(1);
  });
});

describe('GET /export/attendance.csv', () => {
  async function withAttendance() {
    const s = await setup();
    const { ctx, evening, morning, aisha, bilal, chand } = s;
    addSession(ctx, evening.id, '2026-11-30', 1, null, [[aisha.id, 'P']]);
    addSession(ctx, evening.id, '2026-12-02', 1, null, [
      [bilal.id, 'A'],
      [aisha.id, 'P'],
    ]);
    addSession(ctx, evening.id, '2026-12-02', 2, 'Maths, "extra"', [
      [aisha.id, 'L'],
      [bilal.id, 'E'],
    ]);
    addSession(ctx, morning.id, '2026-12-02', 1, '=Revision', [[chand.id, 'P']]);
    addSession(ctx, morning.id, '2027-01-01', 1, null, [[chand.id, 'P']]);
    return s;
  }

  it('lists one row per student per session for the current month by default', async () => {
    const { ctx, owner } = await withAttendance();
    const res = await get(ctx, owner.cookie, '/api/export/attendance.csv');
    expect(res.status).toBe(200);
    expect([...res.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="attendance-2026-12-01_to_2026-12-31.csv"',
    );
    const rows = res.rows;
    expect(rows[0]).toEqual(['Date', 'Batch', 'Slot', 'Title', 'Admission No', 'Name', 'Status']);
    expect(rows.slice(1)).toEqual([
      ['2026-12-02', 'Std 10 Evening', '1', '', 'IQ0001', 'Aisha Khan', 'Present'],
      ['2026-12-02', 'Std 10 Evening', '1', '', 'IQ0002', 'Bilal Ahmed', 'Absent'],
      ['2026-12-02', 'Std 10 Evening', '2', 'Maths, "extra"', 'IQ0001', 'Aisha Khan', 'Late'],
      ['2026-12-02', 'Std 10 Evening', '2', 'Maths, "extra"', 'IQ0002', 'Bilal Ahmed', 'Excused'],
      ['2026-12-02', 'Std 9 Morning', '1', "'=Revision", 'IQ0003', 'Chand Bibi', 'Present'],
    ]);
  });

  it('keeps the batches of one day together, ordered by batch name then slot', async () => {
    const { ctx, owner } = await withAttendance();
    const { rows } = await get(
      ctx,
      owner.cookie,
      '/api/export/attendance.csv?from=2026-12-02&to=2026-12-02',
    );
    expect(rows.slice(1).map((r) => r[1])).toEqual([
      'Std 10 Evening',
      'Std 10 Evening',
      'Std 10 Evening',
      'Std 10 Evening',
      'Std 9 Morning',
    ]);
  });

  it('filters to one batch', async () => {
    const { ctx, owner, morning, evening } = await withAttendance();
    const only = async (id: string) =>
      (await get(ctx, owner.cookie, `/api/export/attendance.csv?batchId=${id}`)).rows
        .slice(1)
        .map((r) => r[1]);
    expect(await only(morning.id)).toEqual(['Std 9 Morning']);
    expect(await only(evening.id)).toHaveLength(4);
    expect((await get(ctx, owner.cookie, '/api/export/attendance.csv?batchId=')).rows).toHaveLength(
      6,
    );
  });

  it('answers 404 for a batch that does not exist instead of an empty file', async () => {
    const { ctx, owner } = await withAttendance();
    const res = await ctx.http(owner.cookie).get('/api/export/attendance.csv?batchId=missing');
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe('NOT_FOUND');
  });

  it('includes both ends of an explicit range and nothing outside it', async () => {
    const { ctx, owner } = await withAttendance();
    const dates = async (query: string) => [
      ...new Set(
        (await get(ctx, owner.cookie, `/api/export/attendance.csv${query}`)).rows
          .slice(1)
          .map((r) => r[0]),
      ),
    ];
    expect(await dates('?from=2026-11-30&to=2026-12-02')).toEqual(['2026-11-30', '2026-12-02']);
    expect(await dates('?from=2026-12-03&to=2026-12-31')).toEqual([]);
    expect(await dates('?from=2026-12-01&to=2027-01-01')).toEqual(['2026-12-02', '2027-01-01']);
  });

  it('rejects bad dates and ranges over 366 days with 422', async () => {
    const { ctx, owner } = await withAttendance();
    const http = ctx.http(owner.cookie);
    for (const query of [
      '?from=nope',
      '?to=2026-02-31',
      '?from=2026-12-15&to=2026-12-01',
      '?from=2025-01-01&to=2026-12-31',
    ]) {
      const res = await http.get(`/api/export/attendance.csv${query}`);
      expect(res.status, query).toBe(422);
    }
    // Validation runs before the batch lookup.
    expect((await http.get('/api/export/attendance.csv?batchId=missing&from=nope')).status).toBe(
      422,
    );
  });

  it('is just a header when nothing was marked', async () => {
    const { ctx, owner } = await setup();
    const { rows } = await get(ctx, owner.cookie, '/api/export/attendance.csv');
    expect(rows).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ backup
describe('GET /export/backup.db', () => {
  const BACKUP = '/api/export/backup.db';
  const scratch: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Points os.tmpdir() at an empty private folder, so the test sees exactly what the endpoint leaves in it. */
  function privateTmp(): string {
    const dir = mkdtempSync(join(tmpdir(), 'iqra-test-tmp-'));
    scratch.push(dir);
    for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, dir);
    return dir;
  }
  const emptied = (dir: string) => vi.waitFor(() => expect(readdirSync(dir)).toEqual([]));
  const download = (ctx: TestContext, cookie: string) =>
    ctx.app.request(BACKUP, { headers: { cookie } });
  const backupAudit = (ctx: TestContext) =>
    ctx.db.select().from(auditLog).where(eq(auditLog.action, 'backup.downloaded')).all();

  it('gives the owner a valid SQLite copy of the whole database, as an attachment that is never cached', async () => {
    const { ctx, owner, aisha } = await setup();
    expect((await pay(ctx, owner.cookie, aisha.id, 150050, '2026-12-10')).status).toBe(201);
    const tmp = privateTmp();

    const res = await download(ctx, owner.cookie);
    expect(res.status).toBe(200);
    expect(readdirSync(tmp)).toHaveLength(1); // the snapshot waits in a private folder while it is sent
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="iqra-backup-${TODAY}.db"`,
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(res.headers.get('content-length')).toBe(String(bytes.length));
    expect(bytes.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\0');

    // It opens, it is intact, and it holds what the live database held a moment ago.
    const copy = new Database(bytes);
    try {
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(copy.prepare('SELECT name FROM students ORDER BY admission_no').pluck().all()).toEqual(
        ['Aisha Khan', 'Bilal Ahmed', 'Chand Bibi'],
      );
      expect(copy.prepare('SELECT count(*) FROM users').pluck().get()).toBe(5);
      expect(copy.prepare('SELECT amount FROM payments').pluck().all()).toEqual([150050]);
    } finally {
      copy.close();
    }
    await emptied(tmp);
  });

  it('names the file for today in IST', async () => {
    const { ctx, owner } = await setup();
    privateTmp();
    ctx.setNow('2026-12-14T19:00:00Z'); // 00:30 IST on the 15th
    const res = await download(ctx, owner.cookie);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="iqra-backup-2026-12-15.db"',
    );
    await res.arrayBuffer();
  });

  it('is a fresh snapshot every time, not a cached file', async () => {
    const { ctx, owner, aisha } = await setup();
    const tmp = privateTmp();
    const count = async () => {
      const copy = new Database(
        Buffer.from(await (await download(ctx, owner.cookie)).arrayBuffer()),
      );
      try {
        return copy.prepare('SELECT count(*) FROM payments').pluck().get();
      } finally {
        copy.close();
      }
    };
    expect(await count()).toBe(0);
    await pay(ctx, owner.cookie, aisha.id, 100000, '2026-12-10');
    expect(await count()).toBe(1);
    await emptied(tmp);
  });

  it('is for the owner only: staff and family get 403, signed out 401, and nothing is made or audited', async () => {
    const { ctx, owner, staff, aisha } = await setup();
    const tmp = privateTmp();
    expect((await ctx.http().get(BACKUP)).status).toBe(401);
    for (const who of [staff, aisha.family]) {
      const res = await download(ctx, who.cookie);
      expect(res.status).toBe(403);
      expect(res.headers.get('content-disposition')).toBeNull();
      const text = await res.text();
      expect(JSON.parse(text).error.code).toBe('FORBIDDEN');
      expect(text).not.toContain('SQLite');
    }
    expect(readdirSync(tmp)).toEqual([]);
    expect(backupAudit(ctx)).toHaveLength(0);

    ctx.sqlite.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(owner.id);
    const blocked = await ctx.http(owner.cookie).get(BACKUP);
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(backupAudit(ctx)).toHaveLength(0);
  });

  it('records each download in the audit trail, with who and how big, and nothing sensitive', async () => {
    const { ctx, owner } = await setup();
    privateTmp();
    const first = Buffer.from(await (await download(ctx, owner.cookie)).arrayBuffer());
    ctx.setNow('2026-12-15T06:30:00Z');
    await (await download(ctx, owner.cookie)).arrayBuffer();

    const entries = ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'backup.downloaded'))
      .orderBy(asc(auditLog.at))
      .all();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      entity: 'backup',
      entityId: null,
      actorId: owner.id,
      actorName: 'Olivia Owner',
      summary: 'Downloaded a backup of the whole database',
    });
    expect(JSON.parse(entries[0]!.details!)).toEqual({
      filename: `iqra-backup-${TODAY}.db`,
      bytes: first.length,
    });
    expect(JSON.parse(entries[1]!.details!).filename).toBe('iqra-backup-2026-12-15.db');
  });

  it('deletes its temporary copy when the client walks away mid-download', async () => {
    const { ctx, owner } = await setup();
    const tmp = privateTmp();
    const res = await download(ctx, owner.cookie);
    expect(res.status).toBe(200);
    expect(readdirSync(tmp)).toHaveLength(1);
    await res.body!.cancel();
    await emptied(tmp);
  });

  it('deletes its temporary copy, answers 500 and audits nothing when the snapshot fails', async () => {
    const { ctx, owner } = await setup();
    const tmp = privateTmp();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exec = ctx.sqlite.exec.bind(ctx.sqlite);
    vi.spyOn(ctx.sqlite, 'exec').mockImplementation((sql) => {
      if (sql.startsWith('VACUUM')) throw new Error('disk full');
      return exec(sql);
    });

    const res = await ctx.http(owner.cookie).get(BACKUP);

    expect(res.status).toBe(500);
    expect(res.json.error.code).toBe('INTERNAL');
    expect(readdirSync(tmp)).toEqual([]);
    expect(backupAudit(ctx)).toHaveLength(0);
    expect(error).toHaveBeenCalledTimes(1);

    vi.restoreAllMocks();
    expect((await download(ctx, owner.cookie)).status).toBe(200);
  });

  it('answers HEAD with the headers alone: no snapshot is taken and nothing is audited', async () => {
    const { ctx, owner } = await setup();
    const tmp = privateTmp();
    const res = await ctx.app.request(BACKUP, {
      method: 'HEAD',
      headers: { cookie: owner.cookie },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="iqra-backup-${TODAY}.db"`,
    );
    expect(await res.text()).toBe('');
    expect(readdirSync(tmp)).toEqual([]);
    expect(backupAudit(ctx)).toHaveLength(0);
    const refused = await ctx.app.request(BACKUP, { method: 'HEAD' });
    expect(refused.status).toBe(401);
  });
});
