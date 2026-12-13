import type { InstituteInfo, instituteSchema } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, DbLike } from '../../db/client';
import { institute } from '../../db/schema';
import { type AuditActor, audit } from '../../lib/audit';

export type InstituteInput = z.output<typeof instituteSchema>;

export function getInstitute(db: DbLike): InstituteInfo {
  const row = db.select().from(institute).where(eq(institute.id, 1)).get();
  if (!row) throw new Error('institute row missing (migrations not applied?)');
  return {
    name: row.name,
    tagline: row.tagline,
    phone: row.phone,
    address: row.address,
    receiptPrefix: row.receiptPrefix,
    admissionPrefix: row.admissionPrefix,
    feeDueDay: row.feeDueDay,
    upiId: row.upiId,
  };
}

/** What the signed-out landing page may show. Everything else stays behind sign-in. */
export function getPublicInstitute(db: DbLike): Pick<InstituteInfo, 'name' | 'tagline'> {
  const { name, tagline } = getInstitute(db);
  return { name, tagline };
}

/**
 * Prefix changes only affect numbers issued afterwards: admission and receipt numbers are
 * stored on the records when they are created and never recomputed.
 */
export function updateInstitute(
  db: Db,
  actor: AuditActor,
  input: InstituteInput,
  now: Date,
): InstituteInfo {
  return db.transaction((tx) => {
    const before = getInstitute(tx);
    const changed = (Object.keys(input) as (keyof InstituteInput)[]).filter(
      (key) => input[key] !== before[key],
    );
    if (changed.length === 0) return before;

    tx.update(institute)
      .set({ ...input, updatedAt: now.toISOString() })
      .where(eq(institute.id, 1))
      .run();
    audit(tx, actor, {
      action: 'institute.updated',
      entity: 'institute',
      summary: `Changed institute settings: ${changed.join(', ')}`,
      details: {
        before: Object.fromEntries(changed.map((key) => [key, before[key]])),
        after: Object.fromEntries(changed.map((key) => [key, input[key]])),
      },
    });
    return getInstitute(tx);
  });
}
