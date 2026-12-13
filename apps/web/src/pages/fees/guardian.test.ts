import { describe, expect, it } from 'vitest';
import { guardianOf } from './guardian';

const base = {
  primaryContact: 'father',
  fatherName: 'Imran',
  fatherPhone: '9876543210',
  motherName: 'Sana',
  motherPhone: '9123456780',
  altPhone: null,
} as const;

describe('guardianOf', () => {
  it('uses the primary contact', () => {
    expect(guardianOf(base)).toEqual({ name: 'Imran', phone: '9876543210' });
    expect(guardianOf({ ...base, primaryContact: 'mother' })).toEqual({
      name: 'Sana',
      phone: '9123456780',
    });
  });

  it('falls back to the other parent when the primary has no phone', () => {
    expect(guardianOf({ ...base, fatherPhone: null })).toEqual({
      name: 'Sana',
      phone: '9123456780',
    });
  });

  it('falls back to the alternate number, keeping a known name', () => {
    expect(
      guardianOf({ ...base, fatherPhone: null, motherPhone: null, altPhone: '9000000001' }),
    ).toEqual({ name: 'Imran', phone: '9000000001' });
  });

  it('can end up with nobody to message', () => {
    expect(
      guardianOf({
        ...base,
        fatherName: null,
        fatherPhone: null,
        motherName: null,
        motherPhone: null,
      }),
    ).toEqual({ name: null, phone: null });
  });
});
