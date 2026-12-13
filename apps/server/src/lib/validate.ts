import { zValidator } from '@hono/zod-validator';
import type { ApiErrorBody } from '@iqra/shared';
import type { ValidationTargets } from 'hono';
import type { ZodType } from 'zod';

/** zValidator with IQRA's uniform 422 body: { error: { code: 'VALIDATION', message, fields } }. */
export function zv<T extends ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c) => {
    if (result.success) return;
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      if (!(key in fields)) fields[key] = issue.message;
    }
    const message = Object.values(fields)[0] ?? 'Please check the form';
    const body: ApiErrorBody = { error: { code: 'VALIDATION', message, fields } };
    return c.json(body, 422);
  });
}
