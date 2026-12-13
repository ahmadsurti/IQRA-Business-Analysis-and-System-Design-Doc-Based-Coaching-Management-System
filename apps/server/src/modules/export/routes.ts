import { Readable } from 'node:stream';
import { dateStr, todayIST } from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { type AppEnv, type Ctx, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import {
  attendanceCsv,
  backupFilename,
  openBackup,
  paymentsCsv,
  resolveRange,
  studentsCsv,
} from './service';

// Query strings arrive as '' when a filter is cleared in the UI; treat that as "not set".
const blankIsMissing = (value: unknown) => (value === '' ? undefined : value);

const rangeQuery = z.object({
  from: z.preprocess(blankIsMissing, dateStr.optional()),
  to: z.preprocess(blankIsMissing, dateStr.optional()),
});
const attendanceQuery = rangeQuery.extend({
  batchId: z.preprocess(blankIsMissing, z.string().optional()),
});

/** The browser saves it under this name, e.g. payments-2026-12-01_to_2026-12-31.csv. */
const csvResponse = (c: Ctx, csv: string, filename: string) =>
  c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });

export const exportRoutes = new Hono<AppEnv>()
  .get('/export/students.csv', requirePermission('export:run'), (c) => {
    const today = todayIST(c.get('now')());
    return csvResponse(c, studentsCsv(c.get('db'), today), `students-${today}.csv`);
  })

  .get('/export/payments.csv', requirePermission('export:run'), zv('query', rangeQuery), (c) => {
    const range = resolveRange(c.req.valid('query'), todayIST(c.get('now')()));
    return csvResponse(
      c,
      paymentsCsv(c.get('db'), range),
      `payments-${range.from}_to_${range.to}.csv`,
    );
  })

  .get(
    '/export/attendance.csv',
    requirePermission('export:run'),
    zv('query', attendanceQuery),
    (c) => {
      const { batchId, ...dates } = c.req.valid('query');
      const range = resolveRange(dates, todayIST(c.get('now')()));
      return csvResponse(
        c,
        attendanceCsv(c.get('db'), range, batchId),
        `attendance-${range.from}_to_${range.to}.csv`,
      );
    },
  )

  // The owner's off-site copy of everything: personal data, so never cached.
  .get('/export/backup.db', requirePermission('export:run'), (c) => {
    const today = todayIST(c.get('now')());
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${backupFilename(today)}"`,
      'Cache-Control': 'no-store',
    };
    // Hono answers HEAD with this handler and drops the body unread: no snapshot, no audit entry.
    if (c.req.method === 'HEAD') return c.body(null, 200, headers);
    const { stream, size } = openBackup(c.get('db'), c.get('sqlite'), currentUser(c), today);
    return c.body(Readable.toWeb(stream) as ReadableStream, 200, {
      ...headers,
      'Content-Length': String(size),
    });
  });
