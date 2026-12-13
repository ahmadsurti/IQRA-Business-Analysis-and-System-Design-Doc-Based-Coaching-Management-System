import type { AuditEntry, Credentials, UserListItem } from '@iqra/shared';
import { ROLES, staffCreateSchema, userUpdateSchema } from '@iqra/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requirePermission } from '../../middleware/auth';
import { listAudit } from './audit-log';
import { createUserAccount, listUsers, resetPassword, updateUser } from './service';

const userListQuery = z.object({
  role: z.enum(ROLES).optional(),
  q: z.string().trim().max(80).optional(),
});

const auditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  // Normalised to the stored format ('...:00.000Z') so string comparison against `at` is exact.
  before: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v).toISOString())
    .optional(),
});

export const usersRoutes = new Hono<AppEnv>()
  .get('/users', requirePermission('users:manage'), zv('query', userListQuery), (c) => {
    const body: { items: UserListItem[] } = { items: listUsers(c.get('db'), c.req.valid('query')) };
    return c.json(body);
  })

  .post(
    '/users/staff',
    requirePermission('users:manage'),
    zv('json', staffCreateSchema),
    async (c) => {
      const body: { user: UserListItem; credentials: Credentials } = await createUserAccount(
        c.get('db'),
        currentUser(c),
        'staff',
        c.req.valid('json'),
      );
      return c.json(body, 201);
    },
  )

  .patch('/users/:id', requirePermission('users:manage'), zv('json', userUpdateSchema), (c) => {
    const body: UserListItem = updateUser(
      c.get('db'),
      currentUser(c),
      c.req.param('id'),
      c.req.valid('json'),
      c.get('now')(),
    );
    return c.json(body);
  })

  .post('/users/:id/reset-password', requirePermission('users:manage'), async (c) => {
    const body: { credentials: Credentials } = {
      credentials: await resetPassword(
        c.get('db'),
        currentUser(c),
        c.req.param('id'),
        c.get('now')(),
      ),
    };
    return c.json(body);
  })

  .get('/audit', requirePermission('audit:read'), zv('query', auditQuery), (c) => {
    const body: { items: AuditEntry[] } = { items: listAudit(c.get('db'), c.req.valid('query')) };
    return c.json(body);
  });
