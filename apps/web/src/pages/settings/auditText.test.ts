import type { AuditEntry } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import {
  auditArea,
  auditRecordLink,
  auditSentence,
  filterAudit,
  isRisky,
  NO_FILTERS,
} from './auditText';

// Summaries are copied from what the server writes (apps/server/src/modules/*/service.ts).
const KNOWN: [action: string, summary: string, sentence: string][] = [
  [
    'academic_year.created',
    'Created academic year 2027-28 (2027-04-01 to 2028-03-31)',
    'Priya created academic year 2027-28 (2027-04-01 to 2028-03-31)',
  ],
  [
    'academic_year.current_set',
    'Current academic year changed from 2025-26 to 2026-27',
    'Priya — Current academic year changed from 2025-26 to 2026-27',
  ],
  [
    'batch.created',
    'Created batch Std 10 (2026-27) at ₹1,500 a month',
    'Priya created batch Std 10 (2026-27) at ₹1,500 a month',
  ],
  [
    'batch.updated',
    'Batch Std 10: monthly fee ₹1,500 to ₹1,800',
    'Priya — Batch Std 10: monthly fee ₹1,500 to ₹1,800',
  ],
  [
    'user.created',
    'Created staff login for Asha Rao (9876543210)',
    'Priya created staff login for Asha Rao (9876543210)',
  ],
  [
    'user.updated',
    'Asha Rao (9876543210): deactivated',
    'Priya — Asha Rao (9876543210): deactivated',
  ],
  [
    'user.password_reset',
    'Reset the password of Asha Rao (9876543210)',
    'Priya reset the password of Asha Rao (9876543210)',
  ],
  ['auth.password_changed', 'Priya changed their password', 'Priya changed their password'],
  [
    'institute.updated',
    'Changed institute settings: name, feeDueDay',
    'Priya changed institute settings: name, feeDueDay',
  ],
  [
    'fee.plan_set',
    'Fee plan for Rohan (IQ0042): ₹1,500 to ₹1,800/month from Oct 2026',
    'Priya — Fee plan for Rohan (IQ0042): ₹1,500 to ₹1,800/month from Oct 2026',
  ],
  [
    'fee.charge_added',
    'Added charge "Books" of ₹300 for Rohan (IQ0042)',
    'Priya added charge "Books" of ₹300 for Rohan (IQ0042)',
  ],
  [
    'fee.charge_voided',
    'Voided charge "Books" of ₹300 for Rohan (IQ0042): added twice',
    'Priya voided charge "Books" of ₹300 for Rohan (IQ0042): added twice',
  ],
  [
    'payment.recorded',
    'Recorded ₹1,500 (RCPT-00123) from Rohan (IQ0042)',
    'Priya recorded ₹1,500 (RCPT-00123) from Rohan (IQ0042)',
  ],
  [
    'payment.voided',
    'Voided receipt RCPT-00123 (₹1,500) of Rohan (IQ0042): duplicate',
    'Priya voided receipt RCPT-00123 (₹1,500) of Rohan (IQ0042): duplicate',
  ],
];

describe('auditSentence', () => {
  it.each(KNOWN)('%s', (action, summary, expected) => {
    expect(auditSentence({ actorName: 'Priya', action, summary })).toBe(expected);
  });

  it('copes with an action it has never seen', () => {
    expect(
      auditSentence({ actorName: 'Priya', action: 'widget.frobbed', summary: 'Something odd' }),
    ).toBe('Priya — Something odd');
  });

  it('names the system when there is no actor', () => {
    expect(auditSentence({ actorName: null, action: 'x.y', summary: 'Recorded a thing' })).toBe(
      'System recorded a thing',
    );
  });
});

describe('auditArea / isRisky / auditRecordLink', () => {
  it('groups by the action namespace and falls back to Other', () => {
    expect(auditArea('payment.voided').id).toBe('money');
    expect(auditArea('fee.plan_set').id).toBe('money');
    expect(auditArea('academic_year.created').id).toBe('settings');
    expect(auditArea('auth.password_changed').id).toBe('logins');
    expect(auditArea('widget.frobbed').id).toBe('other');
    expect(auditArea('').id).toBe('other');
  });
  it('flags voids, deletions and overrides', () => {
    expect(isRisky('payment.voided')).toBe(true);
    expect(isRisky('attendance.overridden')).toBe(true);
    expect(isRisky('payment.recorded')).toBe(false);
  });
  it('links only to screens that exist', () => {
    expect(auditRecordLink('payment', 'p1')?.to).toBe('/payments/p1');
    expect(auditRecordLink('payment', null)).toBeNull();
    expect(auditRecordLink('batch', 'b1')?.to).toBe('/settings/batches');
    expect(auditRecordLink('user', 'u1')).toBeNull();
    expect(auditRecordLink('widget', 'w1')).toBeNull();
  });
});

describe('filterAudit', () => {
  const entry = (id: string, at: string, actorName: string | null, action: string): AuditEntry => ({
    id,
    at,
    actorName,
    action,
    entity: 'x',
    entityId: null,
    summary: 's',
  });
  const entries = [
    entry('1', '2026-12-13T05:00:00.000Z', 'Priya', 'payment.voided'),
    entry('2', '2026-12-12T22:35:00.000Z', 'Asha', 'batch.created'), // 13 Dec 4:05 am IST
    entry('3', '2026-12-12T10:00:00.000Z', null, 'user.updated'),
  ];
  const ids = (f: Partial<typeof NO_FILTERS>) =>
    filterAudit(entries, { ...NO_FILTERS, ...f }).map((e) => e.id);

  it('returns everything with no filters', () => {
    expect(ids({})).toEqual(['1', '2', '3']);
  });
  it('filters by area and by actor (null actor is "System")', () => {
    expect(ids({ area: 'money' })).toEqual(['1']);
    expect(ids({ actor: 'System' })).toEqual(['3']);
    expect(ids({ actor: 'Asha', area: 'settings' })).toEqual(['2']);
  });
  it('compares dates in IST, not UTC', () => {
    expect(ids({ from: '2026-12-13', to: '2026-12-13' })).toEqual(['1', '2']);
    expect(ids({ to: '2026-12-12' })).toEqual(['3']);
  });
});
