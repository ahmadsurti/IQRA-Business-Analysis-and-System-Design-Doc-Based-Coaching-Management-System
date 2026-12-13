import {
  type Credentials,
  can,
  enrollSchema,
  type ImportPreview,
  type ImportResult,
  importSchema,
  type StudentCreated,
  type StudentDetail,
  type StudentListItem,
  studentCreateSchema,
  studentUpdateSchema,
  todayIST,
} from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { assertStudentAccess } from '../../lib/access';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { commitImport, importTemplateCsv, previewImport } from './import';
import {
  createStudent,
  enrollStudent,
  getStudentDetail,
  listStudents,
  resetFamilyPassword,
  updateStudent,
  withdrawStudent,
} from './service';

// Query strings arrive as '' when a filter is cleared in the UI; treat that as "not set".
const blankIsMissing = (value: unknown) => (value === '' ? undefined : value);

const listQuery = z.object({
  q: z.preprocess(blankIsMissing, z.string().trim().max(80).optional()),
  batchId: z.preprocess(blankIsMissing, z.string().optional()),
  status: z.preprocess(blankIsMissing, z.enum(['active', 'inactive']).optional()),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const UTF8_BOM = '﻿';

// The /students/import/* routes are declared before /students/:id so "import" is never an id.
export const studentsRoutes = new Hono<AppEnv>()
  .get('/students', requirePermission('students:read'), zv('query', listQuery), (c) => {
    const body: { items: StudentListItem[]; total: number } = listStudents(
      c.get('db'),
      c.req.valid('query'),
      { withOutstanding: can(currentUser(c).role, 'fees:manage'), now: c.get('now')() },
    );
    return c.json(body);
  })

  .post(
    '/students',
    requirePermission('students:write'),
    zv('json', studentCreateSchema),
    async (c) => {
      const body: StudentCreated = await createStudent(
        c.get('db'),
        currentUser(c),
        c.req.valid('json'),
        c.get('now')(),
      );
      return c.json(body, 201);
    },
  )

  .get('/students/import/template', requirePermission('students:write'), (c) => {
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="iqra-students-template.csv"');
    return c.body(UTF8_BOM + importTemplateCsv(todayIST(c.get('now')())));
  })

  .post(
    '/students/import/preview',
    requirePermission('students:write'),
    zv('json', importSchema),
    (c) => {
      const body: ImportPreview = previewImport(c.get('db'), c.req.valid('json').rows);
      return c.json(body);
    },
  )

  .post(
    '/students/import/commit',
    requirePermission('students:write'),
    zv('json', importSchema),
    async (c) => {
      const body: ImportResult = await commitImport(
        c.get('db'),
        currentUser(c),
        c.req.valid('json').rows,
        c.get('now')(),
      );
      return c.json(body);
    },
  )

  // Owner, staff, or the family of this student.
  .get('/students/:id', requireAuth(), (c) => {
    const db = c.get('db');
    const user = currentUser(c);
    const id = c.req.param('id');
    assertStudentAccess(db, user, id, 'students:read');
    const body: StudentDetail = getStudentDetail(db, id, user.role !== 'family');
    return c.json(body);
  })

  .patch(
    '/students/:id',
    requirePermission('students:write'),
    zv('json', studentUpdateSchema),
    (c) => {
      const body: StudentDetail = updateStudent(
        c.get('db'),
        currentUser(c),
        c.req.param('id'),
        c.req.valid('json'),
        c.get('now')(),
      );
      return c.json(body);
    },
  )

  .post(
    '/students/:id/enrollments',
    requirePermission('students:write'),
    zv('json', enrollSchema),
    (c) => {
      const body: StudentDetail = enrollStudent(
        c.get('db'),
        currentUser(c),
        c.req.param('id'),
        c.req.valid('json').batchId,
        c.get('now')(),
      );
      return c.json(body);
    },
  )

  .delete('/students/:id/enrollments/:batchId', requirePermission('students:write'), (c) => {
    const body: StudentDetail = withdrawStudent(
      c.get('db'),
      currentUser(c),
      c.req.param('id'),
      c.req.param('batchId'),
      c.get('now')(),
    );
    return c.json(body);
  })

  .post('/students/:id/reset-password', requirePermission('students:write'), async (c) => {
    const body: { credentials: Credentials } = {
      credentials: await resetFamilyPassword(
        c.get('db'),
        currentUser(c),
        c.req.param('id'),
        c.get('now')(),
      ),
    };
    return c.json(body);
  });
