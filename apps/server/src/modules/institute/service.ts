import type { InstituteInfo } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { institute } from '../../db/schema';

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
