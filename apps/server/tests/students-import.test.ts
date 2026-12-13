import type { ImportPreview, ImportResult } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { auditLog, counters, feeCharges, feePlans, students, users } from '../src/db/schema';
import { insertUser } from '../src/modules/users/service';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

const FEE = 150000;
const TODAY = '2026-12-14'; // test clock

async function world() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx, 'Std 10 Evening', FEE);
  return { ctx, owner, staff, batch, http: ctx.http(owner.cookie) };
}
type World = Awaited<ReturnType<typeof world>>;

const row = (extra: Record<string, unknown> = {}) => ({
  name: 'Aarav Sharma',
  batch: 'Std 10 Evening',
  fatherName: 'Rajesh Sharma',
  fatherPhone: '9876543210',
  joinedOn: '2026-10-05',
  ...extra,
});

const preview = async (w: World, rows: unknown[]) => {
  const res = await w.http.post('/api/students/import/preview', { rows });
  expect(res.status).toBe(200);
  return res.json as ImportPreview;
};
const commit = (w: World, rows: unknown[]) => w.http.post('/api/students/import/commit', { rows });

const admissionCounter = (ctx: TestContext) =>
  ctx.db.select().from(counters).where(eq(counters.name, 'admission')).get()?.value;
const nothingWritten = (ctx: TestContext) => {
  expect(ctx.db.select().from(students).all()).toEqual([]);
  expect(ctx.db.select().from(users).where(eq(users.role, 'family')).all()).toEqual([]);
  expect(ctx.db.select().from(feePlans).all()).toEqual([]);
  expect(ctx.db.select().from(feeCharges).all()).toEqual([]);
  expect(
    ctx.db
      .select()
      .from(auditLog)
      .all()
      .filter((a) => a.action.startsWith('student.')),
  ).toEqual([]);
  expect(admissionCounter(ctx)).toBe(0);
};

describe('import preview', () => {
  it('accepts good rows, numbers them from 1 and writes nothing', async () => {
    const w = await world();
    const result = await preview(w, [row(), row({ name: 'Zoya Khan', fatherPhone: '9123456780' })]);
    expect(result).toEqual({
      okCount: 2,
      errorCount: 0,
      rows: [
        {
          row: 1,
          ok: true,
          errors: [],
          warnings: [],
          name: 'Aarav Sharma',
          batch: 'Std 10 Evening',
        },
        { row: 2, ok: true, errors: [], warnings: [], name: 'Zoya Khan', batch: 'Std 10 Evening' },
      ],
    });
    nothingWritten(w.ctx);
  });

  it('reports every problem per row, in the CSV column names', async () => {
    const w = await world();
    const result = await preview(w, [
      row(),
      row({ fatherPhone: '12345' }),
      row({ batch: 'Nope Batch' }),
      row({ name: 'A' }),
      row({ fatherPhone: '', motherPhone: null }),
      row({ monthlyFee: 1500.5 }),
      row({ dob: '2026-02-30' }),
      row({ batch: '' }),
      null,
      'just text',
    ]);
    const errorsOf = (n: number) => result.rows[n - 1]!.errors;
    expect(result.rows.map((r) => r.row)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(result.rows.map((r) => r.ok)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(result.okCount).toBe(1);
    expect(result.errorCount).toBe(9);
    expect(errorsOf(2)).toEqual(['father_phone: Enter a 10-digit mobile number']);
    expect(errorsOf(3)).toEqual(['batch: No active batch named "Nope Batch" this year']);
    expect(errorsOf(4)).toEqual(['name: Enter the student name']);
    expect(errorsOf(5)).toEqual(['father_phone: Add at least one parent phone number']);
    expect(errorsOf(6)[0]).toMatch(/^monthly_fee: /);
    expect(errorsOf(7)).toEqual(['dob: Enter a valid date']);
    expect(errorsOf(8)).toEqual(['batch: Batch is required']);
    expect(errorsOf(9)).toHaveLength(1);
    expect(errorsOf(10)).toHaveLength(1);
    expect(result.rows[2]).toMatchObject({ name: 'Aarav Sharma', batch: 'Nope Batch' });
    nothingWritten(w.ctx);
  });

  it('takes sparse rows as a CSV parser gives them: blank cells are fine, phones are normalised', async () => {
    const w = await world();
    const result = await preview(w, [
      { name: 'Minimal Kid', batch: 'Std 10 Evening', altPhone: '+91 98765 43210' },
      row({
        gender: '',
        dob: '',
        school: '',
        motherPhone: '',
        altPhone: '',
        joinedOn: '',
        monthlyFee: null,
      }),
    ]);
    expect(result.rows.map((r) => r.errors)).toEqual([[], []]);
  });

  it('matches the batch by name, ignoring case and spaces, in the current year only', async () => {
    const w = await world();
    expect((await preview(w, [row({ batch: '  std 10 EVENING ' })])).okCount).toBe(1);

    const next = await w.http.post('/api/academic-years', {
      startsOn: '2027-04-01',
      endsOn: '2028-03-31',
    });
    await w.http.post('/api/batches', {
      academicYearId: next.json.id,
      name: 'Std 11 Next Year',
      monthlyFee: 100000,
    });
    const closed = seedBatch(w.ctx, 'Closed batch');
    await w.http.patch(`/api/batches/${closed.id}`, { active: false });
    const result = await preview(w, [
      row({ batch: 'Std 11 Next Year' }),
      row({ batch: 'Closed batch' }),
    ]);
    expect(result.rows.map((r) => r.ok)).toEqual([false, false]);
    expect(result.rows[0]!.errors[0]).toMatch(/No active batch named "Std 11 Next Year"/);
  });

  it('warns, without blocking, about a possible duplicate of an existing student or an earlier row', async () => {
    const w = await world();
    const existing = await w.http.post('/api/students', {
      name: 'Aarav Sharma',
      fatherPhone: '9876543210',
      motherPhone: '9876501234',
      batchId: w.batch.id,
    });
    expect(existing.status).toBe(201);

    const result = await preview(w, [
      row({ name: '  aarav   SHARMA ' }), // 1: same name + same father phone as IQ0001
      row({ name: 'Aarav Sharma', fatherPhone: '9000011111', motherPhone: '9876501234' }), // 2: mother phone matches
      row({ name: 'Aarav Sharma', fatherPhone: '9000022222' }), // 3: same name, new phone: fine
      row({ name: 'Different Child' }), // 4: same phone, different name: fine
      row({ name: 'Meera Iyer', fatherPhone: '9555500000' }), // 5
      row({ name: 'Meera Iyer', fatherPhone: '9555500000' }), // 6: repeats row 5
      row({ name: 'Zoya Khan', fatherPhone: '9444400000', motherPhone: '9444400000' }), // 7: own phones twice
    ]);
    expect(result.rows[0]!.warnings).toEqual([
      'Possible duplicate: same name and phone as Aarav Sharma (IQ0001)',
    ]);
    expect(result.rows[1]!.warnings).toHaveLength(1);
    expect(result.rows[2]!.warnings).toEqual([]);
    expect(result.rows[3]!.warnings).toEqual([]);
    expect(result.rows[4]!.warnings).toEqual([]);
    expect(result.rows[5]!.warnings).toEqual(['Possible duplicate: same name and phone as row 5']);
    expect(result.rows[6]!.warnings).toEqual([]);
    expect(result.rows.every((r) => r.ok)).toBe(true);
    expect(result.errorCount).toBe(0);
  });

  it('takes 1 to 500 rows', async () => {
    const w = await world();
    const post = (rows: unknown) => w.http.post('/api/students/import/preview', { rows });
    expect((await post([])).status).toBe(422);
    expect((await post(Array(501).fill(row()))).status).toBe(422);
    expect((await post('nope')).status).toBe(422);
    expect((await w.http.post('/api/students/import/preview', {})).status).toBe(422);
    const max = await post(Array(500).fill(row()));
    expect(max.status).toBe(200);
    expect(max.json.rows).toHaveLength(500);
  });
});

describe('import commit', () => {
  it('creates every student exactly as the single form would, in row order', async () => {
    const w = await world();
    const res = await commit(w, [
      row({ name: 'Zoya Khan', fatherPhone: '9123456780' }), // batch default fee
      row({ name: 'Aarav Sharma', monthlyFee: 120000, joinedOn: '2027-01-10' }),
      row({
        name: 'Meera Iyer',
        fatherPhone: '',
        motherName: 'Lakshmi',
        motherPhone: '8123456789',
        monthlyFee: 0,
        joinedOn: '',
      }),
    ]);
    expect(res.status).toBe(200);
    const { created } = res.json as ImportResult;
    expect(created.map((c) => [c.student.admissionNo, c.student.name])).toEqual([
      ['IQ0001', 'Zoya Khan'],
      ['IQ0002', 'Aarav Sharma'],
      ['IQ0003', 'Meera Iyer'],
    ]);
    expect(created.every((c) => c.student.batches[0]?.name === 'Std 10 Evening')).toBe(true);
    expect(created.map((c) => c.credentials.loginId)).toEqual(['IQ0001', 'IQ0002', 'IQ0003']);
    expect(new Set(created.map((c) => c.credentials.tempPassword)).size).toBe(3);

    const lookup = (admissionNo: string) => {
      const s = w.ctx.db
        .select()
        .from(students)
        .where(eq(students.admissionNo, admissionNo))
        .get()!;
      return {
        student: s,
        plan: w.ctx.db.select().from(feePlans).where(eq(feePlans.studentId, s.id)).get(),
        charges: w.ctx.db.select().from(feeCharges).where(eq(feeCharges.studentId, s.id)).all(),
      };
    };
    const zoya = lookup('IQ0001');
    expect(zoya.plan).toMatchObject({ monthlyFee: FEE, firstPeriod: '2026-10' });
    expect(zoya.charges).toHaveLength(6); // Oct 2026 - Mar 2027
    expect(zoya.student).toMatchObject({
      primaryContact: 'father',
      fatherPhone: '9123456780',
      status: 'active',
    });
    const aarav = lookup('IQ0002');
    expect(aarav.plan).toMatchObject({ monthlyFee: 120000, firstPeriod: '2027-01' });
    expect(aarav.charges.map((c) => c.amount)).toEqual([120000, 120000, 120000]);
    const meera = lookup('IQ0003');
    expect(meera.student.joinedOn).toBe(TODAY);
    expect(meera.plan?.monthlyFee).toBe(0);
    expect(meera.charges).toEqual([]);

    const audits = w.ctx.db.select().from(auditLog).all();
    expect(audits.filter((a) => a.action === 'student.created')).toHaveLength(3);
    expect(JSON.stringify(audits)).not.toContain(created[0]!.credentials.tempPassword);
  });

  it('gives each family a working login that must be changed on first use', async () => {
    const w = await world();
    const { created } = (
      await commit(w, [row(), row({ name: 'Zoya Khan', fatherPhone: '9123456780' })])
    ).json as ImportResult;
    for (const { credentials, student } of created) {
      const login = await w.ctx.http().post('/api/auth/login', {
        loginId: credentials.loginId.toLowerCase(),
        password: credentials.tempPassword,
      });
      expect(login.status).toBe(200);
      expect(login.json.user).toMatchObject({
        role: 'family',
        mustChangePassword: true,
        name: student.name,
      });
    }
  });

  it('is all-or-nothing: one bad row creates nothing and uses no admission numbers', async () => {
    const w = await world();
    const res = await commit(w, [
      row(),
      row({ name: 'Bad Phone', fatherPhone: '12345' }),
      row({ name: 'Zoya Khan', fatherPhone: '9123456780' }),
      row({ name: 'Ghost Batch', batch: 'Nope' }),
    ]);
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('IMPORT_INVALID');
    expect(res.json.error.message).toMatch(/2 row\(s\).*nothing was imported.*Row 2: father_phone/);
    expect(res.json.error.fields).toEqual({
      'row 2': 'father_phone: Enter a 10-digit mobile number',
      'row 4': 'batch: No active batch named "Nope" this year',
    });
    nothingWritten(w.ctx);

    const next = await w.http.post('/api/students', {
      name: 'First Real',
      fatherPhone: '9123456780',
      batchId: w.batch.id,
    });
    expect(next.json.student.admissionNo).toBe('IQ0001');
  });

  it('re-validates on commit and does not trust a preview', async () => {
    const w = await world();
    expect((await preview(w, [row()])).okCount).toBe(1);
    await w.http.patch(`/api/batches/${w.batch.id}`, { active: false }); // changes after the preview
    const res = await commit(w, [row()]);
    expect(res.status).toBe(422);
    nothingWritten(w.ctx);
  });

  it('only warns about duplicates: they are still imported', async () => {
    const w = await world();
    const first = await commit(w, [row()]);
    expect(first.status).toBe(200);
    const again = await commit(w, [row(), row()]);
    expect(again.status).toBe(200);
    expect(w.ctx.db.select().from(students).all()).toHaveLength(3);
  });

  it('rolls everything back if a row fails mid-way, even after validation passed', async () => {
    const w = await world();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The third family login id is taken, so the third insert collides after two rows were written.
    insertUser(w.ctx.db, { role: 'staff', loginId: 'IQ0003', name: 'Squatter', passwordHash: 'x' });
    const res = await commit(w, [
      row(),
      row({ name: 'Zoya Khan', fatherPhone: '9123456780' }),
      row({ name: 'Meera Iyer', fatherPhone: '9555500000' }),
    ]);
    quiet.mockRestore();
    expect(res.status).toBe(500);
    expect(w.ctx.db.select().from(students).all()).toEqual([]);
    expect(w.ctx.db.select().from(feePlans).all()).toEqual([]);
    expect(w.ctx.db.select().from(feeCharges).all()).toEqual([]);
    expect(admissionCounter(w.ctx)).toBe(0);
    expect(w.ctx.db.select().from(users).where(eq(users.role, 'family')).all()).toEqual([]);
  });

  it('imports the maximum of 500 rows with gap-free numbers, and refuses 501', async () => {
    const w = await world();
    const rows = Array.from({ length: 500 }, (_, i) =>
      row({
        name: `Student ${String(i + 1).padStart(3, '0')}`,
        fatherPhone: `9${String(100000000 + i)}`,
      }),
    );
    const tooMany = await commit(w, [...rows, row()]);
    expect(tooMany.status).toBe(422);
    nothingWritten(w.ctx);

    const res = await commit(w, rows);
    expect(res.status).toBe(200);
    const { created } = res.json as ImportResult;
    expect(created.map((c) => c.student.admissionNo)).toEqual(
      Array.from({ length: 500 }, (_, i) => `IQ${String(i + 1).padStart(4, '0')}`),
    );
    expect(new Set(created.map((c) => c.credentials.tempPassword)).size).toBe(500);
    expect(w.ctx.db.select().from(students).all()).toHaveLength(500);
  });

  it('refuses an empty list', async () => {
    const w = await world();
    expect((await commit(w, [])).status).toBe(422);
    expect((await w.http.post('/api/students/import/commit', {})).status).toBe(422);
  });
});

describe('import template', () => {
  it('is a CSV attachment with a BOM, the documented header and one example row', async () => {
    const w = await world();
    const res = await w.ctx.app.request('/api/students/import/template', {
      headers: { cookie: w.owner.cookie },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/csv/);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="iqra-students-template.csv"',
    );
    // Response.text() strips a BOM, so read the raw bytes.
    const bytes = Buffer.from(await res.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const [header, example, end] = bytes.toString('utf8', 3).split('\r\n');
    expect(header).toBe(
      'name,batch,father_name,father_phone,mother_name,mother_phone,alt_phone,monthly_fee,joined_on,gender,school,dob,address',
    );
    expect(end).toBe('');
    expect(example).toContain(TODAY);
    expect(example).toContain('"12 MG Road, Pune"');
  });

  it('has an example row that really imports, as the web app would map it', async () => {
    const w = await world();
    const res = await w.ctx.app.request('/api/students/import/template', {
      headers: { cookie: w.owner.cookie },
    });
    const [header, example] = (await res.text()).split('\r\n') as [string, string];
    const cells = example.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, ''));
    const mapped = Object.fromEntries(
      header
        .split(',')
        .map((key, i) => [key.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()), cells[i]]),
    );
    const result = await preview(w, [{ ...mapped, monthlyFee: Number(mapped.monthlyFee) * 100 }]);
    expect(result.rows[0]).toMatchObject({ ok: true, errors: [], name: 'Aarav Sharma' });
  });
});

describe('import is owner-only', () => {
  it('turns away staff, families and signed-out callers without writing anything', async () => {
    const w = await world();
    const sam = await seedStudent(w.ctx, w.batch.id);
    const before = w.ctx.db.select().from(students).all().length;
    for (const cookie of [w.staff.cookie, sam.family.cookie, undefined]) {
      const expected = cookie ? 403 : 401;
      const http = w.ctx.http(cookie);
      expect((await http.post('/api/students/import/preview', { rows: [row()] })).status).toBe(
        expected,
      );
      expect((await http.post('/api/students/import/commit', { rows: [row()] })).status).toBe(
        expected,
      );
      expect((await http.get('/api/students/import/template')).status).toBe(expected);
    }
    expect(w.ctx.db.select().from(students).all()).toHaveLength(before);
  });
});
