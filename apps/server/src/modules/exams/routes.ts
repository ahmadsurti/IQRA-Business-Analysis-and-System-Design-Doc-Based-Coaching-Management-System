import {
  type ExamDetail,
  type ExamListItem,
  type ExamResults,
  examSchema,
  marksSaveSchema,
  type StudentResult,
} from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { assertStudentAccess } from '../../lib/access';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import {
  createExam,
  deleteExam,
  getExamDetail,
  getExamResults,
  getStudentResults,
  listExams,
  publishExam,
  saveMarks,
  updateExam,
} from './service';

// Query strings arrive as '' when a filter is cleared in the UI; treat that as "not set".
const blankIsMissing = (value: unknown) => (value === '' ? undefined : value);

const examListQuery = z.object({
  batchId: z.preprocess(blankIsMissing, z.string().optional()),
  status: z.preprocess(blankIsMissing, z.enum(['draft', 'published']).optional()),
});
const examUpdateSchema = examSchema.pick({ title: true, heldOn: true }).partial();

export const examsRoutes = new Hono<AppEnv>()
  .get('/exams', requirePermission('exams:manage'), zv('query', examListQuery), (c) => {
    const body: { items: ExamListItem[] } = {
      items: listExams(c.get('db'), c.req.valid('query')),
    };
    return c.json(body);
  })

  .post('/exams', requirePermission('exams:manage'), zv('json', examSchema), (c) => {
    const body: ExamDetail = createExam(c.get('db'), currentUser(c), c.req.valid('json'));
    return c.json(body, 201);
  })

  .get('/exams/:id', requirePermission('exams:manage'), (c) => {
    const body: ExamDetail = getExamDetail(c.get('db'), c.req.param('id'));
    return c.json(body);
  })

  .patch('/exams/:id', requirePermission('exams:manage'), zv('json', examUpdateSchema), (c) => {
    const body: ExamDetail = updateExam(c.get('db'), c.req.param('id'), c.req.valid('json'));
    return c.json(body);
  })

  .put('/exams/:id/marks', requirePermission('exams:manage'), zv('json', marksSaveSchema), (c) => {
    const { detail, updatedStudents } = saveMarks(
      c.get('db'),
      currentUser(c),
      c.req.param('id'),
      c.req.valid('json').entries,
      c.get('now')(),
    );
    for (const student of updatedStudents) {
      void c.get('notifier').toStudentFamilies([student.studentId], {
        title: 'Marks updated',
        body: `${detail.exam.title}: marks were updated for ${student.name}.`,
        url: '/results',
      });
    }
    const body: ExamDetail = detail;
    return c.json(body);
  })

  .post('/exams/:id/publish', requirePermission('exams:manage'), (c) => {
    const { detail, studentIds } = publishExam(
      c.get('db'),
      currentUser(c),
      c.req.param('id'),
      c.get('now')(),
    );
    void c.get('notifier').toStudentFamilies(studentIds, {
      title: 'Results published',
      body: `${detail.exam.title} results are now available.`,
      url: '/results',
    });
    const body: ExamDetail = detail;
    return c.json(body);
  })

  .delete('/exams/:id', requirePermission('exams:manage'), (c) => {
    deleteExam(c.get('db'), currentUser(c), c.req.param('id'));
    return c.json({ ok: true });
  })

  .get('/exams/:id/results', requirePermission('exams:manage'), (c) => {
    const body: ExamResults = getExamResults(c.get('db'), c.req.param('id'));
    return c.json(body);
  })

  // Owner, staff, or the family of this student: published exams only.
  .get('/students/:id/results', requireAuth(), (c) => {
    const db = c.get('db');
    const studentId = c.req.param('id');
    assertStudentAccess(db, currentUser(c), studentId, 'students:read');
    const body: { items: StudentResult[] } = { items: getStudentResults(db, studentId) };
    return c.json(body);
  });
