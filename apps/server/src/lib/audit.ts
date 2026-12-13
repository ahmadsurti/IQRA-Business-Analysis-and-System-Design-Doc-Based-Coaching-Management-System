import type { DbLike } from '../db/client';
import { auditLog } from '../db/schema';
import { newId } from './ids';

export interface AuditActor {
  id: string | null;
  name: string | null;
}

export interface AuditEvent {
  /** Dot-namespaced verb, e.g. 'payment.recorded', 'payment.voided', 'marks.updated'. */
  action: string;
  entity: string;
  entityId?: string | null;
  /** One human-readable line. Never include passwords or secrets. */
  summary: string;
  details?: Record<string, unknown>;
}

/** Write inside the same transaction as the change it describes. */
export function audit(db: DbLike, actor: AuditActor | null, event: AuditEvent): void {
  db.insert(auditLog)
    .values({
      id: newId(),
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? null,
      action: event.action,
      entity: event.entity,
      entityId: event.entityId ?? null,
      summary: event.summary,
      details: event.details ? JSON.stringify(event.details) : null,
    })
    .run();
}
