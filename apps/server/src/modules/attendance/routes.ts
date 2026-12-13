import {
  type AttendanceOverview,
  attendanceSaveSchema,
  currentPeriodIST,
  dateStr,
  periodStr,
  type RosterResponse,
  type StudentAttendance,
  todayIST,
} from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { assertStudentAccess } from '../../lib/access';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { getOverview, getRoster, getStudentAttendance, saveAttendance } from './service';

// Query strings arrive as '' when a filter is cleared in the UI; treat that as "not set".
const blankIsMissing = (value: unknown) => (value === '' ? undefined : value);

const rosterQuery = z.object({
  batchId: z.string().min(1),
  date: z.preprocess(blankIsMissing, dateStr.optional()),
  slot: z.preprocess(blankIsMissing, z.coerce.number().int().min(1).max(6).default(1)),
});
const overviewQuery = z.object({ date: z.preprocess(blankIsMissing, dateStr.optional()) });
const monthQuery = z.object({ month: z.preprocess(blankIsMissing, periodStr.optional()) });

export const attendanceRoutes = new Hono<AppEnv>()
  .get('/attendance/roster', requirePermission('students:read'), zv('query', rosterQuery), (c) => {
    const { batchId, date, slot } = c.req.valid('query');
    const today = todayIST(c.get('now')());
    const body: RosterResponse = getRoster(
      c.get('db'),
      currentUser(c),
      { batchId, date: date ?? today, slot },
      today,
    );
    return c.json(body);
  })

  .put(
    '/attendance/session',
    requirePermission('attendance:mark'),
    zv('json', attendanceSaveSchema),
    (c) => {
      const { roster, absentToNotify } = saveAttendance(
        c.get('db'),
        c.req.valid('json'),
        currentUser(c),
        c.get('now')(),
      );
      for (const student of absentToNotify) {
        void c.get('notifier').toStudentFamilies([student.id], {
          title: 'Absent today',
          body: `${student.name} was marked absent today.`,
          url: '/attendance',
        });
      }
      const body: RosterResponse = roster;
      return c.json(body);
    },
  )

  .get(
    '/attendance/overview',
    requirePermission('students:read'),
    zv('query', overviewQuery),
    (c) => {
      const { date } = c.req.valid('query');
      const body: AttendanceOverview = getOverview(c.get('db'), date ?? todayIST(c.get('now')()));
      return c.json(body);
    },
  )

  // Owner, staff, or the family of this student.
  .get('/students/:id/attendance', requireAuth(), zv('query', monthQuery), (c) => {
    const db = c.get('db');
    const studentId = c.req.param('id');
    assertStudentAccess(db, currentUser(c), studentId, 'students:read');
    const { month } = c.req.valid('query');
    const body: StudentAttendance = getStudentAttendance(
      db,
      studentId,
      month ?? currentPeriodIST(c.get('now')()),
    );
    return c.json(body);
  });
