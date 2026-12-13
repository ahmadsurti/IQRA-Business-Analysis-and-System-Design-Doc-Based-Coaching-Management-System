import {
  can,
  chargeSchema,
  type DuesResponse,
  dateStr,
  type FeeDashboard,
  type FeeStatement,
  feePlanSchema,
  formatINR,
  type PaymentCreated,
  type PaymentRecord,
  paymentSchema,
  voidSchema,
} from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { accessibleStudentIds, assertStudentAccess } from '../../lib/access';
import { type AppEnv, currentUser } from '../../lib/context';
import { forbidden, notFound } from '../../lib/errors';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import {
  addCharge,
  changeFeePlan,
  getDashboard,
  getDues,
  getFeeStatement,
  getPayment,
  listPayments,
  recordPayment,
  voidCharge,
  voidPayment,
} from './service';

// Query strings arrive as '' when a filter is cleared in the UI; treat that as "not set".
const blankIsMissing = (value: unknown) => (value === '' ? undefined : value);

const paymentsQuery = z.object({
  from: z.preprocess(blankIsMissing, dateStr.optional()),
  to: z.preprocess(blankIsMissing, dateStr.optional()),
  studentId: z.preprocess(blankIsMissing, z.string().optional()),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const duesQuery = z.object({
  batchId: z.preprocess(blankIsMissing, z.string().optional()),
  minMonths: z.preprocess(blankIsMissing, z.coerce.number().int().min(0).max(120).optional()),
  q: z.preprocess(blankIsMissing, z.string().trim().max(80).optional()),
});

export const feesRoutes = new Hono<AppEnv>()
  // Owner, or the family of this student.
  .get('/students/:id/fees', requireAuth(), (c) => {
    const db = c.get('db');
    const studentId = c.req.param('id');
    assertStudentAccess(db, currentUser(c), studentId, 'fees:manage');
    const body: FeeStatement = getFeeStatement(db, studentId, c.get('now')());
    return c.json(body);
  })

  .put(
    '/students/:id/fee-plan',
    requirePermission('fees:manage'),
    zv('json', feePlanSchema),
    (c) => {
      const body: FeeStatement = changeFeePlan(
        c.get('db'),
        c.req.param('id'),
        c.req.valid('json'),
        currentUser(c),
        c.get('now')(),
      );
      return c.json(body);
    },
  )

  .post(
    '/students/:id/charges',
    requirePermission('fees:manage'),
    zv('json', chargeSchema),
    (c) => {
      const body: FeeStatement = addCharge(
        c.get('db'),
        c.req.param('id'),
        c.req.valid('json'),
        currentUser(c),
        c.get('now')(),
      );
      return c.json(body);
    },
  )

  .post('/charges/:id/void', requirePermission('fees:manage'), zv('json', voidSchema), (c) => {
    const body: FeeStatement = voidCharge(
      c.get('db'),
      c.req.param('id'),
      c.req.valid('json').reason,
      currentUser(c),
      c.get('now')(),
    );
    return c.json(body);
  })

  .post('/payments', requirePermission('fees:manage'), zv('json', paymentSchema), (c) => {
    const body: PaymentCreated = recordPayment(
      c.get('db'),
      c.req.valid('json'),
      currentUser(c),
      c.get('now')(),
    );
    const { payment } = body;
    void c.get('notifier').toStudentFamilies([payment.studentId], {
      title: 'Payment received',
      body: `${formatINR(payment.amount)} received. Receipt ${payment.receiptNo}`,
      url: '/fees',
    });
    return c.json(body, 201);
  })

  .get('/payments', requirePermission('fees:manage'), zv('query', paymentsQuery), (c) =>
    c.json(listPayments(c.get('db'), c.req.valid('query'))),
  )

  // Owner, or the family of the student who paid.
  .get('/payments/:id', requireAuth(), (c) => {
    const db = c.get('db');
    const user = currentUser(c);
    if (user.role !== 'family' && !can(user.role, 'fees:manage')) throw forbidden();
    const payment = getPayment(db, c.req.param('id'));
    const isTheirs = (p: PaymentRecord) =>
      user.role !== 'family' || accessibleStudentIds(db, user.id).includes(p.studentId);
    // Someone else's receipt looks exactly like one that does not exist.
    if (!payment || !isTheirs(payment)) throw notFound('Payment not found');
    const body: PaymentRecord = payment;
    return c.json(body);
  })

  .post('/payments/:id/void', requirePermission('fees:manage'), zv('json', voidSchema), (c) => {
    const body: PaymentRecord = voidPayment(
      c.get('db'),
      c.req.param('id'),
      c.req.valid('json').reason,
      currentUser(c),
      c.get('now')(),
    );
    return c.json(body);
  })

  .get('/fees/dues', requirePermission('fees:manage'), zv('query', duesQuery), (c) => {
    const body: DuesResponse = getDues(c.get('db'), c.get('now')(), c.req.valid('query'));
    return c.json(body);
  })

  .get('/fees/dashboard', requirePermission('fees:manage'), (c) => {
    const body: FeeDashboard = getDashboard(c.get('db'), c.get('now')());
    return c.json(body);
  });
