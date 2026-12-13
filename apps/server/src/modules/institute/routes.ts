import type { InstituteInfo } from '@iqra/shared';
import { instituteSchema } from '@iqra/shared';
import { Hono } from 'hono';
import { type AppEnv, currentUser } from '../../lib/context';
import { zv } from '../../lib/validate';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { getInstitute, getPublicInstitute, updateInstitute } from './service';

export const instituteRoutes = new Hono<AppEnv>()
  .get('/institute/public', (c) => {
    const body: Pick<InstituteInfo, 'name' | 'tagline'> = getPublicInstitute(c.get('db'));
    return c.json(body);
  })

  .get('/institute', requireAuth(), (c) => {
    const body: InstituteInfo = getInstitute(c.get('db'));
    return c.json(body);
  })

  .put('/institute', requirePermission('settings:manage'), zv('json', instituteSchema), (c) => {
    const body: InstituteInfo = updateInstitute(
      c.get('db'),
      currentUser(c),
      c.req.valid('json'),
      c.get('now')(),
    );
    return c.json(body);
  });
