import { pushSubscribeSchema } from '@iqra/shared';
import { Hono } from 'hono';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth } from '../../middleware/auth';
import { vapidFrom } from './notifier';
import { subscribe, unsubscribe } from './service';

const unsubscribeSchema = pushSubscribeSchema.pick({ endpoint: true });

// Every signed-in user, family included: they are the ones who receive the notifications.
export const pushRoutes = new Hono<AppEnv>()
  .get('/push/config', requireAuth(), (c) =>
    c.json({ publicKey: vapidFrom(c.get('config'))?.publicKey ?? null }),
  )

  .post('/push/subscribe', requireAuth(), zv('json', pushSubscribeSchema), (c) => {
    subscribe(c.get('db'), currentUser(c).id, c.req.valid('json'), c.get('now')());
    return c.json({ ok: true });
  })

  .post('/push/unsubscribe', requireAuth(), zv('json', unsubscribeSchema), (c) => {
    unsubscribe(c.get('db'), currentUser(c).id, c.req.valid('json').endpoint);
    return c.json({ ok: true });
  });
