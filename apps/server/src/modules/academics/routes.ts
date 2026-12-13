import type { AcademicYear, Batch } from '@iqra/shared';
import { academicYearSchema, batchSchema, batchUpdateSchema } from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import {
  createAcademicYear,
  createBatch,
  listAcademicYears,
  listBatches,
  setCurrentYear,
  updateBatch,
} from './service';

const batchListQuery = z.object({
  yearId: z.string().min(1).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const academicsRoutes = new Hono<AppEnv>()
  .get('/academic-years', requireAuth(), (c) => {
    const body: { items: AcademicYear[] } = { items: listAcademicYears(c.get('db')) };
    return c.json(body);
  })

  .post(
    '/academic-years',
    requirePermission('settings:manage'),
    zv('json', academicYearSchema),
    (c) => {
      const body: AcademicYear = createAcademicYear(
        c.get('db'),
        currentUser(c),
        c.req.valid('json'),
      );
      return c.json(body, 201);
    },
  )

  .post('/academic-years/:id/set-current', requirePermission('settings:manage'), (c) => {
    const body: AcademicYear = setCurrentYear(c.get('db'), currentUser(c), c.req.param('id'));
    return c.json(body);
  })

  .get('/batches', requirePermission('students:read'), zv('query', batchListQuery), (c) => {
    const body: { items: Batch[] } = { items: listBatches(c.get('db'), c.req.valid('query')) };
    return c.json(body);
  })

  .post('/batches', requirePermission('settings:manage'), zv('json', batchSchema), (c) => {
    const body: Batch = createBatch(c.get('db'), currentUser(c), c.req.valid('json'));
    return c.json(body, 201);
  })

  .patch(
    '/batches/:id',
    requirePermission('settings:manage'),
    zv('json', batchUpdateSchema),
    (c) => {
      const body: Batch = updateBatch(
        c.get('db'),
        currentUser(c),
        c.req.param('id'),
        c.req.valid('json'),
      );
      return c.json(body);
    },
  );
