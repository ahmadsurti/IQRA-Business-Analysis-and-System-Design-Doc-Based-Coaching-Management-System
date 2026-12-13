import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { auditLog, enrollments, examMarks, examSubjects, exams, students } from '../src/db/schema';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

/*
 * Default test clock: Monday 14 Dec 2026, 12:00 IST. The standard exam is Maths /100 + Science /50
 * (maxTotal 150) for Std 10 Evening, whose roster is Asha, Bela, Chitra and Dev.
 */
const SUBJECTS = [
  { name: 'Maths', maxMarks: 100 },
  { name: 'Science', maxMarks: 50 },
];

async function world() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx);
  const asha = await seedStudent(ctx, batch.id, { name: 'Asha' });
  const bela = await seedStudent(ctx, batch.id, { name: 'Bela' });
  const chitra = await seedStudent(ctx, batch.id, { name: 'Chitra' });
  const dev = await seedStudent(ctx, batch.id, { name: 'Dev' });
  const otherBatch = seedBatch(ctx, 'Std 9 Morning');
  const zara = await seedStudent(ctx, otherBatch.id, { name: 'Zara' });
  return {
    ctx,
    owner,
    staff,
    batch,
    otherBatch,
    asha,
    bela,
    chitra,
    dev,
    zara,
    http: ctx.http(owner.cookie),
    staffHttp: ctx.http(staff.cookie),
  };
}
type World = Awaited<ReturnType<typeof world>>;

async function create(w: World, body: Record<string, unknown> = {}) {
  const res = await w.http.post('/api/exams', {
    batchId: w.batch.id,
    title: 'Term 1',
    heldOn: '2026-12-01',
    subjects: SUBJECTS,
    ...body,
  });
  expect(res.status).toBe(201);
  return res.json;
}

const subjectId = (detail: any, name: string): string =>
  detail.subjects.find((s: any) => s.name === name).id;

const cellOf = (detail: any, studentId: string, subject: string) =>
  detail.students.find((s: any) => s.studentId === studentId)?.marks[subjectId(detail, subject)];

type Entry = [studentId: string, subject: string, marks: number | null, absent?: boolean];

const marksBody = (detail: any, entries: Entry[]) => ({
  entries: entries.map(([studentId, subject, marks, absent = false]) => ({
    examSubjectId: subjectId(detail, subject),
    studentId,
    marks,
    absent,
  })),
});

const put = (w: World, detail: any, entries: Entry[], http = w.http) =>
  http.put(`/api/exams/${detail.exam.id}/marks`, marksBody(detail, entries));

/** Asha 140, Bela 120, Chitra 120, Dev nothing. */
async function enterSheet(w: World, detail: any) {
  const res = await put(w, detail, [
    [w.asha.id, 'Maths', 90],
    [w.asha.id, 'Science', 50],
    [w.bela.id, 'Maths', 80],
    [w.bela.id, 'Science', 40],
    [w.chitra.id, 'Maths', 70],
    [w.chitra.id, 'Science', 50],
  ]);
  expect(res.status).toBe(200);
  return res.json;
}

const publish = (w: World, detail: any) => w.http.post(`/api/exams/${detail.exam.id}/publish`);

async function publishedExam(w: World, body: Record<string, unknown> = {}) {
  const detail = await create(w, body);
  await enterSheet(w, detail);
  const res = await publish(w, detail);
  expect(res.status).toBe(200);
  return res.json;
}

const auditRows = (ctx: TestContext, action: string) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, action)).all();

const markRows = (ctx: TestContext) => ctx.db.select().from(examMarks).all();

const fieldsOf = (res: { json: any }) => res.json.error.fields ?? {};

// ------------------------------------------------------------------------------------------
describe('create exam', () => {
  it('creates a draft with ordered subjects and the batch roster, and audits it', async () => {
    const w = await world();
    const res = await w.http.post('/api/exams', {
      batchId: w.batch.id,
      title: 'Term 1',
      heldOn: '2026-12-01',
      subjects: [
        { name: 'Science', maxMarks: 50 },
        { name: 'Maths', maxMarks: 100 },
        { name: 'English', maxMarks: 75 },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.json.exam).toEqual({
      id: expect.any(String),
      title: 'Term 1',
      heldOn: '2026-12-01',
      batchId: w.batch.id,
      batchName: 'Std 10 Evening',
      status: 'draft',
      subjectCount: 3,
      maxTotal: 225,
      markedCount: 0,
      completeCount: 0,
      studentCount: 4,
    });
    expect(res.json.subjects.map((s: any) => [s.name, s.maxMarks])).toEqual([
      ['Science', 50],
      ['Maths', 100],
      ['English', 75],
    ]);
    expect(res.json.students.map((s: any) => [s.name, s.admissionNo, s.marks])).toEqual([
      ['Asha', w.asha.admissionNo, {}],
      ['Bela', w.bela.admissionNo, {}],
      ['Chitra', w.chitra.admissionNo, {}],
      ['Dev', w.dev.admissionNo, {}],
    ]);

    const [entry, ...rest] = auditRows(w.ctx, 'exam.created');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      actorId: w.owner.id,
      entity: 'exam',
      entityId: res.json.exam.id,
    });
    expect(entry!.summary).toContain('Term 1');
  });

  it('lets staff create exams too', async () => {
    const w = await world();
    const res = await w.staffHttp.post('/api/exams', {
      batchId: w.batch.id,
      title: 'Unit test',
      heldOn: '2026-12-10',
      subjects: [{ name: 'Maths', maxMarks: 20 }],
    });
    expect(res.status).toBe(201);
    expect(auditRows(w.ctx, 'exam.created')[0]!.actorId).toBe(w.staff.id);
  });

  it('builds the roster from active enrollments of active students, ordered by name ignoring case', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const batch = seedBatch(ctx);
    const other = seedBatch(ctx, 'Std 9');
    await seedStudent(ctx, batch.id, { name: 'charlie' });
    await seedStudent(ctx, batch.id, { name: 'Bob' });
    await seedStudent(ctx, batch.id, { name: 'alice' });
    const left = await seedStudent(ctx, batch.id, { name: 'Left' });
    const dormant = await seedStudent(ctx, batch.id, { name: 'Dormant' });
    await seedStudent(ctx, other.id, { name: 'Elsewhere' });
    ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, left.id))
      .run();
    ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, dormant.id)).run();

    const res = await ctx.http(owner.cookie).post('/api/exams', {
      batchId: batch.id,
      title: 'Term 1',
      heldOn: '2026-12-01',
      subjects: SUBJECTS,
    });
    expect(res.status).toBe(201);
    expect(res.json.students.map((s: any) => s.name)).toEqual(['alice', 'Bob', 'charlie']);
    expect(res.json.exam.studentCount).toBe(3);
  });

  it('rejects duplicate subject names, ignoring case, and creates nothing', async () => {
    const w = await world();
    const res = await w.http.post('/api/exams', {
      batchId: w.batch.id,
      title: 'Term 1',
      heldOn: '2026-12-01',
      subjects: [
        { name: 'Maths', maxMarks: 100 },
        { name: 'Science', maxMarks: 50 },
        { name: 'maths', maxMarks: 20 },
      ],
    });
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('VALIDATION');
    expect(Object.keys(fieldsOf(res))).toEqual(['subjects.2.name']);
    expect(w.ctx.db.select().from(exams).all()).toEqual([]);
    expect(auditRows(w.ctx, 'exam.created')).toEqual([]);
  });

  it('rejects an unknown batch and invalid bodies', async () => {
    const w = await world();
    const base = { batchId: w.batch.id, title: 'T1', heldOn: '2026-12-01', subjects: SUBJECTS };
    expect((await w.http.post('/api/exams', { ...base, batchId: 'nope' })).status).toBe(404);
    expect((await w.http.post('/api/exams', { ...base, subjects: [] })).status).toBe(422);
    expect((await w.http.post('/api/exams', { ...base, heldOn: '2026-13-40' })).status).toBe(422);
    expect((await w.http.post('/api/exams', { ...base, title: ' ' })).status).toBe(422);
    expect(
      (await w.http.post('/api/exams', { ...base, subjects: [{ name: 'Maths', maxMarks: 0 }] }))
        .status,
    ).toBe(422);
    expect(w.ctx.db.select().from(exams).all()).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------
describe('read, update, list, delete', () => {
  it('GET /exams/:id returns the detail, 404 for unknown ids', async () => {
    const w = await world();
    const d = await create(w);
    const res = await w.http.get(`/api/exams/${d.exam.id}`);
    expect(res.status).toBe(200);
    expect(res.json).toEqual(d);
    expect((await w.http.get('/api/exams/missing')).status).toBe(404);
  });

  it('PATCH changes only title and heldOn', async () => {
    const w = await world();
    const d = await create(w);
    const res = await w.http.patch(`/api/exams/${d.exam.id}`, {
      title: 'Term 1 (re-test)',
      heldOn: '2026-12-08',
      batchId: w.otherBatch.id,
      status: 'published',
    });
    expect(res.status).toBe(200);
    expect(res.json.exam).toMatchObject({
      title: 'Term 1 (re-test)',
      heldOn: '2026-12-08',
      batchId: w.batch.id,
      status: 'draft',
    });
    expect(res.json.subjects).toEqual(d.subjects);

    const onlyTitle = await w.http.patch(`/api/exams/${d.exam.id}`, { title: 'Final' });
    expect(onlyTitle.json.exam).toMatchObject({ title: 'Final', heldOn: '2026-12-08' });
    expect((await w.http.patch(`/api/exams/${d.exam.id}`, {})).status).toBe(200);
  });

  it('PATCH validates and 404s', async () => {
    const w = await world();
    const d = await create(w);
    expect((await w.http.patch(`/api/exams/${d.exam.id}`, { heldOn: 'soon' })).status).toBe(422);
    expect((await w.http.patch(`/api/exams/${d.exam.id}`, { title: 'x' })).status).toBe(422);
    expect((await w.http.patch('/api/exams/missing', { title: 'Final' })).status).toBe(404);
  });

  it('lists newest first with counts, and filters by batch and status', async () => {
    const w = await world();
    const older = await create(w, { title: 'Older', heldOn: '2026-11-01' });
    const first = await create(w, { title: 'Same day A', heldOn: '2026-12-01' });
    const second = await create(w, { title: 'Same day B', heldOn: '2026-12-01' });
    const other = await create(w, {
      batchId: w.otherBatch.id,
      title: 'Nine',
      heldOn: '2026-12-05',
      subjects: [{ name: 'Maths', maxMarks: 40 }],
    });
    await put(w, older, [[w.asha.id, 'Maths', 50]]);
    await publish(w, older);

    const all = await w.http.get('/api/exams');
    expect(all.status).toBe(200);
    expect(all.json.items.map((e: any) => e.title)).toEqual([
      'Nine',
      'Same day B',
      'Same day A',
      'Older',
    ]);
    expect(all.json.items[0]).toMatchObject({
      id: other.exam.id,
      batchName: 'Std 9 Morning',
      subjectCount: 1,
      maxTotal: 40,
      studentCount: 1,
      markedCount: 0,
    });
    expect(all.json.items[3]).toMatchObject({
      id: older.exam.id,
      status: 'published',
      subjectCount: 2,
      maxTotal: 150,
      studentCount: 4,
      markedCount: 1,
    });

    const byBatch = await w.http.get(`/api/exams?batchId=${w.otherBatch.id}`);
    expect(byBatch.json.items.map((e: any) => e.id)).toEqual([other.exam.id]);
    const drafts = await w.http.get('/api/exams?status=draft');
    expect(drafts.json.items.map((e: any) => e.id)).toEqual([
      other.exam.id,
      second.exam.id,
      first.exam.id,
    ]);
    const published = await w.http.get(`/api/exams?status=published&batchId=${w.batch.id}`);
    expect(published.json.items.map((e: any) => e.id)).toEqual([older.exam.id]);
    expect((await w.http.get('/api/exams?status=&batchId=')).json.items).toHaveLength(4);
    expect((await w.http.get('/api/exams?status=archived')).status).toBe(422);
    expect((await w.staffHttp.get('/api/exams')).status).toBe(200);
  });

  it('counts marked students on the roster only, including absent ones, and who is complete', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [
      [w.asha.id, 'Maths', 50],
      [w.asha.id, 'Science', 20],
      [w.bela.id, 'Maths', null, true],
      [w.chitra.id, 'Maths', 10],
    ]);
    // Chitra leaves the batch: she is no longer on the roster, so no longer counted.
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, w.chitra.id))
      .run();
    const res = await w.http.get(`/api/exams/${d.exam.id}`);
    // Only Asha has both subjects; Bela has one (absent) and Chitra is off the roster.
    expect(res.json.exam).toMatchObject({ markedCount: 2, completeCount: 1, studentCount: 3 });
    expect(res.json.students.map((s: any) => s.name)).toEqual(['Asha', 'Bela', 'Dev']);
  });

  it('deletes a draft with its subjects and marks, and audits it', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [[w.asha.id, 'Maths', 50]]);
    expect(markRows(w.ctx)).toHaveLength(1);

    const res = await w.http.delete(`/api/exams/${d.exam.id}`);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true });
    expect(w.ctx.db.select().from(exams).all()).toEqual([]);
    expect(w.ctx.db.select().from(examSubjects).all()).toEqual([]);
    expect(markRows(w.ctx)).toEqual([]);
    const [entry, ...rest] = auditRows(w.ctx, 'exam.deleted');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actorId: w.owner.id, entityId: d.exam.id });
    expect(JSON.parse(entry!.details!)).toMatchObject({ title: 'Term 1', markedCount: 1 });
    expect((await w.http.get(`/api/exams/${d.exam.id}`)).status).toBe(404);
  });

  it('refuses to delete a published exam and keeps everything', async () => {
    const w = await world();
    const d = await publishedExam(w);
    const res = await w.http.delete(`/api/exams/${d.exam.id}`);
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe('EXAM_PUBLISHED');
    expect((await w.http.get(`/api/exams/${d.exam.id}`)).json.exam.status).toBe('published');
    expect(markRows(w.ctx)).toHaveLength(6);
    expect(auditRows(w.ctx, 'exam.deleted')).toEqual([]);
    expect((await w.http.delete('/api/exams/missing')).status).toBe(404);
  });
});

// ------------------------------------------------------------------------------------------
describe('save marks', () => {
  it('stores marks, returns them in the grid and writes one summary audit with no push', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 90],
      [w.asha.id, 'Science', 45.5],
      [w.bela.id, 'Maths', 80],
    ]);
    expect(res.status).toBe(200);
    expect(cellOf(res.json, w.asha.id, 'Maths')).toEqual({ marks: 90, absent: false });
    expect(cellOf(res.json, w.asha.id, 'Science')).toEqual({ marks: 45.5, absent: false });
    expect(cellOf(res.json, w.bela.id, 'Maths')).toEqual({ marks: 80, absent: false });
    expect(cellOf(res.json, w.bela.id, 'Science')).toBeUndefined();
    expect(cellOf(res.json, w.chitra.id, 'Maths')).toBeUndefined();
    expect(res.json.exam.markedCount).toBe(2);

    const [entry, ...rest] = auditRows(w.ctx, 'marks.entered');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actorId: w.owner.id, entityId: d.exam.id });
    expect(JSON.parse(entry!.details!)).toEqual({ entries: 3, students: 2 });
    expect(auditRows(w.ctx, 'marks.updated')).toEqual([]);
    expect(w.ctx.pushes).toEqual([]);
  });

  it('accepts zero and exactly the maximum, and a zero counts as entered', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 100],
      [w.asha.id, 'Science', 0],
    ]);
    expect(res.status).toBe(200);
    expect(cellOf(res.json, w.asha.id, 'Maths')).toEqual({ marks: 100, absent: false });
    expect(cellOf(res.json, w.asha.id, 'Science')).toEqual({ marks: 0, absent: false });
  });

  it('rejects marks above the maximum, naming the student and subject, and saves nothing', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 60],
      [w.bela.id, 'Science', 50.5],
    ]);
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('VALIDATION');
    expect(res.json.error.message).toContain('Bela');
    expect(res.json.error.message).toContain('Science');
    expect(res.json.error.message).toContain('50');
    expect(Object.keys(fieldsOf(res))).toEqual(['entries.1.marks']);
    // The valid first entry was not saved either.
    expect(markRows(w.ctx)).toEqual([]);
    expect(auditRows(w.ctx, 'marks.entered')).toEqual([]);
  });

  it('rejects negative marks', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [[w.asha.id, 'Maths', -1]]);
    expect(res.status).toBe(422);
    expect(Object.keys(fieldsOf(res))).toEqual(['entries.0.marks']);
    expect(markRows(w.ctx)).toEqual([]);
  });

  it('keeps half marks exact and rejects more than two decimals', async () => {
    const w = await world();
    const d = await create(w);
    const ok = await put(w, d, [
      [w.asha.id, 'Maths', 7.5],
      [w.asha.id, 'Science', 12.25],
    ]);
    expect(cellOf(ok.json, w.asha.id, 'Maths').marks).toBe(7.5);
    expect(cellOf(ok.json, w.asha.id, 'Science').marks).toBe(12.25);

    const bad = await put(w, d, [[w.bela.id, 'Maths', 7.555]]);
    expect(bad.status).toBe(422);
    expect(bad.json.error.message).toContain('Bela');
    expect(bad.json.error.message).toContain('decimal');
    expect(markRows(w.ctx)).toHaveLength(2);
  });

  it('absent forces marks to null, even when marks are sent along', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [[w.asha.id, 'Maths', 55, true]]);
    expect(res.status).toBe(200);
    expect(cellOf(res.json, w.asha.id, 'Maths')).toEqual({ marks: null, absent: true });
    expect(markRows(w.ctx)[0]).toMatchObject({ marks: null, absent: true });
    expect(res.json.exam.markedCount).toBe(1);
  });

  it('marks null with absent false clears the cell and deletes the row', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [
      [w.asha.id, 'Maths', 55],
      [w.asha.id, 'Science', null, true],
    ]);
    expect(markRows(w.ctx)).toHaveLength(2);

    const res = await put(w, d, [
      [w.asha.id, 'Maths', null],
      [w.asha.id, 'Science', null],
    ]);
    expect(res.status).toBe(200);
    expect(res.json.students[0].marks).toEqual({});
    expect(res.json.exam.markedCount).toBe(0);
    expect(markRows(w.ctx)).toEqual([]);
  });

  it('clearing a cell that was never entered is accepted and writes nothing', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [[w.asha.id, 'Maths', null]]);
    expect(res.status).toBe(200);
    expect(markRows(w.ctx)).toEqual([]);
    expect(auditRows(w.ctx, 'marks.entered')).toEqual([]);
  });

  it('overwrites an absence with marks and marks with an absence', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [
      [w.asha.id, 'Maths', null, true],
      [w.asha.id, 'Science', 30],
    ]);
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 60],
      [w.asha.id, 'Science', null, true],
    ]);
    expect(cellOf(res.json, w.asha.id, 'Maths')).toEqual({ marks: 60, absent: false });
    expect(cellOf(res.json, w.asha.id, 'Science')).toEqual({ marks: null, absent: true });
    expect(markRows(w.ctx)).toHaveLength(2);
  });

  it('records who saved and when, and leaves untouched cells alone', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [[w.asha.id, 'Maths', 80]]);
    const first = markRows(w.ctx)[0]!;
    expect(first).toMatchObject({ updatedBy: w.owner.id, updatedAt: '2026-12-14T06:30:00.000Z' });

    w.ctx.setNow('2026-12-15T06:30:00Z');
    // Same value again: no write, no audit.
    await put(w, d, [[w.asha.id, 'Maths', 80]], w.staffHttp);
    expect(markRows(w.ctx)[0]).toEqual(first);
    expect(auditRows(w.ctx, 'marks.entered')).toHaveLength(1);

    await put(w, d, [[w.asha.id, 'Maths', 81]], w.staffHttp);
    expect(markRows(w.ctx)[0]).toMatchObject({
      marks: 81,
      updatedBy: w.staff.id,
      updatedAt: '2026-12-15T06:30:00.000Z',
    });
    expect(auditRows(w.ctx, 'marks.entered')).toHaveLength(2);
  });

  it('refuses students outside the roster and saves nothing', async () => {
    const w = await world();
    const d = await create(w);
    const elsewhere = await put(w, d, [
      [w.asha.id, 'Maths', 50],
      [w.zara.id, 'Maths', 50],
    ]);
    expect(elsewhere.status).toBe(422);
    expect(Object.keys(fieldsOf(elsewhere))).toEqual(['entries.1.studentId']);

    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(and(eq(enrollments.studentId, w.bela.id), eq(enrollments.batchId, w.batch.id)))
      .run();
    expect((await put(w, d, [[w.bela.id, 'Maths', 50]])).status).toBe(422);

    w.ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, w.dev.id)).run();
    expect((await put(w, d, [[w.dev.id, 'Maths', 50]])).status).toBe(422);

    const unknown = await w.http.put(`/api/exams/${d.exam.id}/marks`, {
      entries: [{ examSubjectId: subjectId(d, 'Maths'), studentId: 'no-such-student', marks: 5 }],
    });
    expect(unknown.status).toBe(422);
    expect(markRows(w.ctx)).toEqual([]);
  });

  it('refuses subjects that belong to another exam or do not exist', async () => {
    const w = await world();
    const d = await create(w);
    const other = await create(w, { title: 'Term 2' });
    const foreign = await w.http.put(`/api/exams/${d.exam.id}/marks`, {
      entries: [{ examSubjectId: subjectId(other, 'Maths'), studentId: w.asha.id, marks: 5 }],
    });
    expect(foreign.status).toBe(422);
    expect(Object.keys(fieldsOf(foreign))).toEqual(['entries.0.examSubjectId']);
    const bogus = await w.http.put(`/api/exams/${d.exam.id}/marks`, {
      entries: [{ examSubjectId: 'bogus', studentId: w.asha.id, marks: 5 }],
    });
    expect(bogus.status).toBe(422);
    expect(markRows(w.ctx)).toEqual([]);
  });

  it('refuses the same cell twice in one request', async () => {
    const w = await world();
    const d = await create(w);
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 50],
      [w.asha.id, 'Maths', 60],
    ]);
    expect(res.status).toBe(422);
    expect(res.json.error.message).toContain('Asha');
    expect(markRows(w.ctx)).toEqual([]);
  });

  it('is atomic: one bad entry at the end rejects the whole save and its audit', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [[w.asha.id, 'Maths', 10]]);
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 99],
      [w.bela.id, 'Maths', 80],
      [w.chitra.id, 'Maths', 70],
      [w.dev.id, 'Maths', 101],
    ]);
    expect(res.status).toBe(422);
    expect(markRows(w.ctx)).toHaveLength(1);
    expect(markRows(w.ctx)[0]).toMatchObject({ studentId: w.asha.id, marks: 10 });
    expect(auditRows(w.ctx, 'marks.entered')).toHaveLength(1);
  });

  it('validates the body and the exam id', async () => {
    const w = await world();
    const d = await create(w);
    expect((await w.http.put(`/api/exams/${d.exam.id}/marks`, { entries: [] })).status).toBe(422);
    expect((await w.http.put(`/api/exams/${d.exam.id}/marks`, {})).status).toBe(422);
    const missing = await w.http.put('/api/exams/missing/marks', {
      entries: [{ examSubjectId: 'x', studentId: 'y', marks: 1 }],
    });
    expect(missing.status).toBe(404);
  });
});

// ------------------------------------------------------------------------------------------
describe('publish', () => {
  it('refuses to publish with no marks at all', async () => {
    const w = await world();
    const d = await create(w);
    const res = await publish(w, d);
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe('NO_MARKS');
    expect((await w.http.get(`/api/exams/${d.exam.id}`)).json.exam.status).toBe('draft');
    expect(auditRows(w.ctx, 'exam.published')).toEqual([]);
    expect(w.ctx.pushes).toEqual([]);

    // A cleared cell is not a mark either.
    await put(w, d, [[w.asha.id, 'Maths', 5]]);
    await put(w, d, [[w.asha.id, 'Maths', null]]);
    expect((await publish(w, d)).status).toBe(409);
  });

  it('publishes, stamps publishedAt, audits, and notifies the roster families only', async () => {
    const w = await world();
    const d = await create(w, { title: 'Half Yearly' });
    await enterSheet(w, d);
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, w.chitra.id))
      .run();
    w.ctx.setNow('2026-12-16T09:00:00Z');

    const res = await publish(w, d);
    expect(res.status).toBe(200);
    expect(res.json.exam).toMatchObject({ status: 'published', markedCount: 2, studentCount: 3 });
    expect(w.ctx.db.select().from(exams).get()!.publishedAt).toBe('2026-12-16T09:00:00.000Z');

    const [entry, ...rest] = auditRows(w.ctx, 'exam.published');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ actorId: w.owner.id, entity: 'exam', entityId: d.exam.id });

    expect(w.ctx.pushes).toEqual([
      {
        kind: 'studentFamilies',
        targets: [w.asha.id, w.bela.id, w.dev.id],
        message: {
          title: 'Results published',
          body: 'Half Yearly results are now available.',
          url: '/results',
        },
      },
    ]);
  });

  it('cannot be published twice', async () => {
    const w = await world();
    const d = await publishedExam(w);
    w.ctx.pushes.length = 0;
    const again = await publish(w, d);
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('ALREADY_PUBLISHED');
    expect(auditRows(w.ctx, 'exam.published')).toHaveLength(1);
    expect(w.ctx.pushes).toEqual([]);
    expect((await publish(w, { exam: { id: 'missing' } })).status).toBe(404);
  });

  it('an exam where everyone was absent can be published (absence is an entry)', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [[w.asha.id, 'Maths', null, true]]);
    expect((await publish(w, d)).status).toBe(200);
  });

  it('lets staff publish', async () => {
    const w = await world();
    const d = await create(w);
    await enterSheet(w, d);
    expect((await w.staffHttp.post(`/api/exams/${d.exam.id}/publish`)).status).toBe(200);
    expect(auditRows(w.ctx, 'exam.published')[0]!.actorId).toBe(w.staff.id);
  });
});

// ------------------------------------------------------------------------------------------
describe('editing marks after publishing', () => {
  it('audits old and new values per changed student and notifies only their families', async () => {
    const w = await world();
    const d = await publishedExam(w);
    w.ctx.pushes.length = 0;
    const draftSaves = auditRows(w.ctx, 'marks.entered').length;

    const res = await put(w, d, [
      [w.asha.id, 'Maths', 95],
      [w.asha.id, 'Science', 50],
      [w.bela.id, 'Maths', 80],
      [w.dev.id, 'Maths', 60],
      [w.chitra.id, 'Science', null, true],
    ]);
    expect(res.status).toBe(200);

    const rows = auditRows(w.ctx, 'marks.updated');
    expect(rows).toHaveLength(3);
    expect(auditRows(w.ctx, 'marks.entered')).toHaveLength(draftSaves);
    const byStudent = Object.fromEntries(
      rows.map((r) => [JSON.parse(r.details!).studentId, JSON.parse(r.details!).changes]),
    );
    expect(Object.keys(byStudent).sort()).toEqual([w.asha.id, w.chitra.id, w.dev.id].sort());
    expect(byStudent[w.asha.id]).toEqual([
      {
        subject: 'Maths',
        from: { marks: 90, absent: false },
        to: { marks: 95, absent: false },
      },
    ]);
    expect(byStudent[w.dev.id]).toEqual([
      { subject: 'Maths', from: null, to: { marks: 60, absent: false } },
    ]);
    expect(byStudent[w.chitra.id]).toEqual([
      {
        subject: 'Science',
        from: { marks: 50, absent: false },
        to: { marks: null, absent: true },
      },
    ]);
    expect(rows[0]).toMatchObject({ actorId: w.owner.id, entity: 'exam', entityId: d.exam.id });
    expect(rows[0]!.summary).toContain('Asha');

    expect(w.ctx.pushes).toEqual([
      {
        kind: 'studentFamilies',
        targets: [w.asha.id],
        message: {
          title: 'Marks updated',
          body: 'Term 1: marks were updated for Asha.',
          url: '/results',
        },
      },
      {
        kind: 'studentFamilies',
        targets: [w.dev.id],
        message: {
          title: 'Marks updated',
          body: 'Term 1: marks were updated for Dev.',
          url: '/results',
        },
      },
      {
        kind: 'studentFamilies',
        targets: [w.chitra.id],
        message: {
          title: 'Marks updated',
          body: 'Term 1: marks were updated for Chitra.',
          url: '/results',
        },
      },
    ]);
  });

  it('a save that changes nothing writes no audit and sends no push', async () => {
    const w = await world();
    const d = await publishedExam(w);
    w.ctx.pushes.length = 0;
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 90],
      [w.bela.id, 'Science', 40],
    ]);
    expect(res.status).toBe(200);
    expect(auditRows(w.ctx, 'marks.updated')).toEqual([]);
    expect(w.ctx.pushes).toEqual([]);
  });

  it('a rejected edit changes nothing, audits nothing and notifies nobody', async () => {
    const w = await world();
    const d = await publishedExam(w);
    w.ctx.pushes.length = 0;
    const res = await put(w, d, [
      [w.asha.id, 'Maths', 95],
      [w.bela.id, 'Maths', 500],
    ]);
    expect(res.status).toBe(422);
    expect(cellOf((await w.http.get(`/api/exams/${d.exam.id}`)).json, w.asha.id, 'Maths')).toEqual({
      marks: 90,
      absent: false,
    });
    expect(auditRows(w.ctx, 'marks.updated')).toEqual([]);
    expect(w.ctx.pushes).toEqual([]);
  });

  it('the edit shows up in the results immediately', async () => {
    const w = await world();
    const d = await publishedExam(w);
    await put(w, d, [[w.bela.id, 'Maths', 100]]);
    const res = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(res.json.rows.map((r: any) => [r.name, r.total, r.rank])).toEqual([
      ['Asha', 140, 1],
      ['Bela', 140, 1],
      ['Chitra', 120, 3],
      ['Dev', 0, null],
    ]);
  });
});

// ------------------------------------------------------------------------------------------
describe('exam results', () => {
  it('ranks with standard competition ranking and computes stats, for a draft too', async () => {
    const w = await world();
    const d = await create(w);
    await enterSheet(w, d);

    const res = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(res.status).toBe(200);
    expect(res.json.exam).toMatchObject({ status: 'draft', maxTotal: 150 });
    expect(res.json.subjects).toEqual(d.subjects);
    expect(res.json.rows.map((r: any) => [r.name, r.rank, r.total, r.percent])).toEqual([
      ['Asha', 1, 140, 93.33],
      ['Bela', 2, 120, 80],
      ['Chitra', 2, 120, 80],
      ['Dev', null, 0, null],
    ]);
    expect(res.json.stats).toEqual({ count: 3, average: 126.67, highest: 140, maxTotal: 150 });
    expect(res.json.rows[0]).toEqual({
      rank: 1,
      studentId: w.asha.id,
      admissionNo: w.asha.admissionNo,
      name: 'Asha',
      total: 140,
      percent: 93.33,
      perSubject: [
        { examSubjectId: subjectId(d, 'Maths'), marks: 90, absent: false, maxMarks: 100 },
        { examSubjectId: subjectId(d, 'Science'), marks: 50, absent: false, maxMarks: 50 },
      ],
    });
    expect(res.json.rows[3].perSubject).toEqual([
      { examSubjectId: subjectId(d, 'Maths'), marks: null, absent: false, maxMarks: 100 },
      { examSubjectId: subjectId(d, 'Science'), marks: null, absent: false, maxMarks: 50 },
    ]);
    expect((await w.staffHttp.get(`/api/exams/${d.exam.id}/results`)).status).toBe(200);
  });

  it('lists tied students by name and unranked students last, ordered by name', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [
      [w.dev.id, 'Maths', 50],
      [w.chitra.id, 'Maths', 50],
      [w.bela.id, 'Maths', null, true],
      [w.bela.id, 'Science', null, true],
      [w.asha.id, 'Maths', 70],
    ]);
    const res = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(res.json.rows.map((r: any) => [r.name, r.rank])).toEqual([
      ['Asha', 1],
      ['Chitra', 2],
      ['Dev', 2],
      ['Bela', null],
    ]);
    // Bela was absent throughout: unranked, zero, flagged absent.
    expect(res.json.rows[3]).toMatchObject({ total: 0, percent: null });
    expect(res.json.rows[3].perSubject.map((p: any) => p.absent)).toEqual([true, true]);
    expect(res.json.stats).toMatchObject({ count: 3, average: 56.67, highest: 70 });
  });

  it('a real zero is ranked; an absent subject counts as zero but a mark in another still ranks', async () => {
    const w = await world();
    const d = await create(w);
    await put(w, d, [
      [w.asha.id, 'Maths', 0],
      [w.bela.id, 'Maths', null, true],
      [w.bela.id, 'Science', 20],
    ]);
    const res = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(res.json.rows.map((r: any) => [r.name, r.rank, r.total, r.percent])).toEqual([
      ['Bela', 1, 20, 13.33],
      ['Asha', 2, 0, 0],
      ['Chitra', null, 0, null],
      ['Dev', null, 0, null],
    ]);
  });

  it('sums fractional marks exactly and ties on equal totals', async () => {
    const w = await world();
    const d = await create(w, {
      subjects: [
        { name: 'A', maxMarks: 1 },
        { name: 'B', maxMarks: 1 },
      ],
    });
    await put(w, d, [
      [w.asha.id, 'A', 0.1],
      [w.asha.id, 'B', 0.2],
      [w.bela.id, 'A', 0.3],
      [w.chitra.id, 'A', 0.29],
    ]);
    const res = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(res.json.rows.map((r: any) => [r.name, r.rank, r.total])).toEqual([
      ['Asha', 1, 0.3],
      ['Bela', 1, 0.3],
      ['Chitra', 3, 0.29],
      ['Dev', null, 0],
    ]);
    expect(res.json.rows[0].percent).toBe(15);
    expect(res.json.stats).toEqual({ count: 3, average: 0.3, highest: 0.3, maxTotal: 2 });
  });

  it('has no stats to speak of before anything is entered', async () => {
    const w = await world();
    const d = await create(w);
    const res = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(res.json.rows.map((r: any) => r.rank)).toEqual([null, null, null, null]);
    expect(res.json.stats).toEqual({ count: 0, average: null, highest: null, maxTotal: 150 });
    expect((await w.http.get('/api/exams/missing/results')).status).toBe(404);
  });

  it("keeps a student's marks and everyone's rank after they leave the batch", async () => {
    const w = await world();
    const d = await publishedExam(w);
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, w.asha.id))
      .run();
    const results = await w.http.get(`/api/exams/${d.exam.id}/results`);
    expect(results.json.rows.map((r: any) => [r.name, r.rank])).toEqual([
      ['Asha', 1],
      ['Bela', 2],
      ['Chitra', 2],
      ['Dev', null],
    ]);
    // ...but she can no longer be given new marks.
    const detail = await w.http.get(`/api/exams/${d.exam.id}`);
    expect(detail.json.students.map((s: any) => s.name)).toEqual(['Bela', 'Chitra', 'Dev']);
    expect((await put(w, d, [[w.asha.id, 'Maths', 1]])).status).toBe(422);
  });
});

// ------------------------------------------------------------------------------------------
describe('student results', () => {
  it('hides drafts from the family and shows published exams with rank and class figures', async () => {
    const w = await world();
    const d = await create(w);
    await enterSheet(w, d);
    const family = w.ctx.http(w.asha.family.cookie);

    const draft = await family.get(`/api/students/${w.asha.id}/results`);
    expect(draft.status).toBe(200);
    expect(draft.json).toEqual({ items: [] });

    await publish(w, d);
    const res = await family.get(`/api/students/${w.asha.id}/results`);
    expect(res.status).toBe(200);
    expect(res.json.items).toEqual([
      {
        exam: { id: d.exam.id, title: 'Term 1', heldOn: '2026-12-01', batchName: 'Std 10 Evening' },
        subjects: [
          {
            examSubjectId: subjectId(d, 'Maths'),
            name: 'Maths',
            maxMarks: 100,
            marks: 90,
            absent: false,
          },
          {
            examSubjectId: subjectId(d, 'Science'),
            name: 'Science',
            maxMarks: 50,
            marks: 50,
            absent: false,
          },
        ],
        total: 140,
        maxTotal: 150,
        percent: 93.33,
        rank: 1,
        rankedOf: 3,
        classAverage: 126.67,
        highestTotal: 140,
      },
    ]);

    const bela = await w.ctx.http(w.bela.family.cookie).get(`/api/students/${w.bela.id}/results`);
    expect(bela.json.items[0]).toMatchObject({ rank: 2, total: 120, rankedOf: 3 });
  });

  it('never exposes another student in a family response', async () => {
    const w = await world();
    await publishedExam(w);
    const res = await w.ctx.http(w.asha.family.cookie).get(`/api/students/${w.asha.id}/results`);
    const text = JSON.stringify(res.json);
    for (const other of [w.bela, w.chitra, w.dev, w.zara]) {
      expect(text).not.toContain(other.name);
      expect(text).not.toContain(other.admissionNo);
      expect(text).not.toContain(other.id);
    }
    expect(Object.keys(res.json.items[0]).sort()).toEqual([
      'classAverage',
      'exam',
      'highestTotal',
      'maxTotal',
      'percent',
      'rank',
      'rankedOf',
      'subjects',
      'total',
    ]);
  });

  it("answers 404 for another family's child, 401 signed out, and lets owner and staff read", async () => {
    const w = await world();
    await publishedExam(w);
    const asha = w.ctx.http(w.asha.family.cookie);
    expect((await asha.get(`/api/students/${w.bela.id}/results`)).status).toBe(404);
    expect((await asha.get(`/api/students/${w.zara.id}/results`)).status).toBe(404);
    expect((await asha.get('/api/students/missing/results')).status).toBe(404);
    expect((await w.ctx.http().get(`/api/students/${w.asha.id}/results`)).status).toBe(401);
    expect((await w.http.get(`/api/students/${w.asha.id}/results`)).status).toBe(200);
    const staff = await w.staffHttp.get(`/api/students/${w.asha.id}/results`);
    expect(staff.status).toBe(200);
    expect(staff.json.items).toHaveLength(1);
    expect((await w.http.get('/api/students/missing/results')).status).toBe(404);
  });

  it('lists newest first and only for exams the student belongs to', async () => {
    const w = await world();
    await publishedExam(w, { title: 'Old', heldOn: '2026-10-01' });
    await publishedExam(w, { title: 'New', heldOn: '2026-12-01' });
    await publishedExam(w, { title: 'Middle', heldOn: '2026-11-01' });
    const nine = await create(w, {
      batchId: w.otherBatch.id,
      title: 'Nine',
      subjects: [{ name: 'Maths', maxMarks: 40 }],
    });
    await w.http.put(`/api/exams/${nine.exam.id}/marks`, {
      entries: [
        { examSubjectId: subjectId(nine, 'Maths'), studentId: w.zara.id, marks: 30, absent: false },
      ],
    });
    await publish(w, nine);

    const asha = await w.ctx.http(w.asha.family.cookie).get(`/api/students/${w.asha.id}/results`);
    expect(asha.json.items.map((r: any) => r.exam.title)).toEqual(['New', 'Middle', 'Old']);
    const zara = await w.ctx.http(w.zara.family.cookie).get(`/api/students/${w.zara.id}/results`);
    expect(zara.json.items.map((r: any) => [r.exam.title, r.rank, r.rankedOf])).toEqual([
      ['Nine', 1, 1],
    ]);
  });

  it('shows a rostered student with nothing entered as unranked', async () => {
    const w = await world();
    await publishedExam(w);
    const res = await w.ctx.http(w.dev.family.cookie).get(`/api/students/${w.dev.id}/results`);
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0]).toMatchObject({
      total: 0,
      percent: null,
      rank: null,
      rankedOf: 3,
      classAverage: 126.67,
      highestTotal: 140,
    });
    expect(res.json.items[0].subjects.map((s: any) => [s.marks, s.absent])).toEqual([
      [null, false],
      [null, false],
    ]);
  });

  it('still shows a published result after the student left the batch, with the original rank', async () => {
    const w = await world();
    await publishedExam(w);
    w.ctx.db
      .update(enrollments)
      .set({ status: 'completed' })
      .where(eq(enrollments.batchId, w.batch.id))
      .run();
    const res = await w.ctx.http(w.bela.family.cookie).get(`/api/students/${w.bela.id}/results`);
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0]).toMatchObject({ total: 120, rank: 2, rankedOf: 3 });
    // A student with no marks and no active enrollment has nothing to show.
    const dev = await w.ctx.http(w.dev.family.cookie).get(`/api/students/${w.dev.id}/results`);
    expect(dev.json.items).toEqual([]);
  });

  it('reflects a post-publish correction in rank and class figures', async () => {
    const w = await world();
    const d = await publishedExam(w);
    await put(w, d, [[w.chitra.id, 'Maths', 100]]);
    const res = await w.ctx.http(w.asha.family.cookie).get(`/api/students/${w.asha.id}/results`);
    expect(res.json.items[0]).toMatchObject({
      rank: 2,
      classAverage: 136.67,
      highestTotal: 150,
    });
  });
});

// ------------------------------------------------------------------------------------------
describe('authorization', () => {
  async function requests(w: World) {
    const d = await create(w);
    await put(w, d, [[w.asha.id, 'Maths', 50]]);
    const id = d.exam.id;
    const marks = marksBody(d, [[w.asha.id, 'Maths', 51]]);
    const sheet = {
      batchId: w.batch.id,
      title: 'Another',
      heldOn: '2026-12-02',
      subjects: SUBJECTS,
    };
    return [
      ['GET /exams', (h: ReturnType<TestContext['http']>) => h.get('/api/exams')],
      ['POST /exams', (h: ReturnType<TestContext['http']>) => h.post('/api/exams', sheet)],
      ['GET /exams/:id', (h: ReturnType<TestContext['http']>) => h.get(`/api/exams/${id}`)],
      [
        'PATCH /exams/:id',
        (h: ReturnType<TestContext['http']>) => h.patch(`/api/exams/${id}`, { title: 'Renamed' }),
      ],
      [
        'PUT /exams/:id/marks',
        (h: ReturnType<TestContext['http']>) => h.put(`/api/exams/${id}/marks`, marks),
      ],
      [
        'POST /exams/:id/publish',
        (h: ReturnType<TestContext['http']>) => h.post(`/api/exams/${id}/publish`),
      ],
      [
        'GET /exams/:id/results',
        (h: ReturnType<TestContext['http']>) => h.get(`/api/exams/${id}/results`),
      ],
      ['DELETE /exams/:id', (h: ReturnType<TestContext['http']>) => h.delete(`/api/exams/${id}`)],
    ] as const;
  }

  it('answers 401 to every exam endpoint when signed out', async () => {
    const w = await world();
    for (const [name, call] of await requests(w)) {
      const res = await call(w.ctx.http());
      expect([name, res.status]).toEqual([name, 401]);
    }
  });

  it('answers 403 to a family user on every exam endpoint and changes nothing', async () => {
    const w = await world();
    const calls = await requests(w);
    const before = {
      exams: w.ctx.db.select().from(exams).all(),
      marks: markRows(w.ctx),
      audit: w.ctx.db.select().from(auditLog).all().length,
    };
    const family = w.ctx.http(w.asha.family.cookie);
    for (const [name, call] of calls) {
      const res = await call(family);
      expect([name, res.status]).toEqual([name, 403]);
    }
    expect(w.ctx.db.select().from(exams).all()).toEqual(before.exams);
    expect(markRows(w.ctx)).toEqual(before.marks);
    expect(w.ctx.db.select().from(auditLog).all().length).toBe(before.audit);
  });

  it('lets staff use every exam endpoint', async () => {
    const w = await world();
    for (const [name, call] of await requests(w)) {
      const res = await call(w.staffHttp);
      expect([name, [401, 403].includes(res.status)]).toEqual([name, false]);
    }
  });
});
