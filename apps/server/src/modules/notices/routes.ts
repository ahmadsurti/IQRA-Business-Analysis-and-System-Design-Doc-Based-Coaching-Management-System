import { type Notice, noticeSchema, todayIST } from '@iqra/shared';
import { Hono } from 'hono';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { createNotice, deleteNotice, listNotices, pushNotice } from './service';

export const noticesRoutes = new Hono<AppEnv>()
  // Everyone signed in; what a family sees is decided in the service from their own children.
  .get('/notices', requireAuth(), (c) => {
    const items: Notice[] = listNotices(c.get('db'), currentUser(c), todayIST(c.get('now')()));
    return c.json({ items });
  })

  .post('/notices', requirePermission('notices:manage'), zv('json', noticeSchema), (c) => {
    const db = c.get('db');
    const body: Notice = createNotice(db, c.req.valid('json'), currentUser(c), c.get('now')());
    pushNotice(db, c.get('notifier'), body);
    return c.json(body, 201);
  })

  .delete('/notices/:id', requirePermission('notices:manage'), (c) => {
    deleteNotice(c.get('db'), c.req.param('id'), currentUser(c), c.get('now')());
    return c.json({ ok: true });
  });
