import type { ImportPreview } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import { autoMap, mappingProblem, parseCsv, prepareRows } from './csv';
import {
  createdLogins,
  credentialsCsv,
  humanise,
  importable,
  problemsCsv,
  reviewRows,
  tally,
  templateCsv,
} from './csvReview';
import type { ImportPayload } from './importFields';

describe('review', () => {
  const parsed = parseCsv(
    'name,batch,father_phone\nAsha,Std 9,9876543210\nVikram,Std 77,12345\nDev,Std 9,9123456780',
  );
  const prepared = prepareRows(parsed, autoMap(parsed.headers));
  const preview: ImportPreview = {
    okCount: 2,
    errorCount: 1,
    rows: [
      { row: 1, ok: true, errors: [], warnings: [], name: 'Asha', batch: 'Std 9' },
      {
        row: 2,
        ok: false,
        errors: [
          'batch: No active batch named "Std 77" this year',
          'father_phone: Enter a 10-digit mobile number',
        ],
        warnings: [],
        name: 'Vikram',
        batch: 'Std 77',
      },
      {
        row: 3,
        ok: true,
        errors: [],
        warnings: ['Possible duplicate: same name and phone as Dev (IQ0003)'],
        name: 'Dev',
        batch: 'Std 9',
      },
    ],
  };

  it('keeps the spreadsheet row number and uses readable field names in errors', () => {
    const review = reviewRows(prepared, preview);
    expect(review.map((r) => [r.rowNo, r.ok])).toEqual([
      [2, true],
      [3, false],
      [4, true],
    ]);
    expect(review[1]?.errors).toEqual([
      'Batch: No active batch named "Std 77" this year',
      "Father's phone: Enter a 10-digit mobile number",
    ]);
    expect(review[2]?.warnings).toHaveLength(1);
  });

  it('fails a row the server liked when a cell could not be read on our side', () => {
    const p = parseCsv('name,batch,phone,fee\nAsha,Std 9,9876543210,abc');
    const prep = prepareRows(p, autoMap(p.headers));
    const [row] = reviewRows(prep, {
      okCount: 1,
      errorCount: 0,
      rows: [{ row: 1, ok: true, errors: [], warnings: [], name: 'Asha', batch: 'Std 9' }],
    });
    expect(row?.ok).toBe(false);
    expect(row?.errors[0]).toMatch(/^Monthly fee \(₹\): "abc"/);
  });

  it('counts ready, possible duplicates and problems, and leaves duplicates out unless asked', () => {
    const review = reviewRows(prepared, preview);
    expect(tally(review)).toEqual({ ready: 1, duplicates: 1, bad: 1 });
    expect(importable(review, false).map((r) => r.name)).toEqual(['Asha']);
    expect(importable(review, true).map((r) => r.name)).toEqual(['Asha', 'Dev']);
  });

  it('humanise leaves unknown messages alone', () => {
    expect(humanise('Something else')).toBe('Something else');
  });

  it('hands back only the broken rows, in the original layout, with a problems column', () => {
    const csv = problemsCsv(parsed, reviewRows(prepared, preview));
    const back = parseCsv(csv);
    expect(back.headers).toEqual(['name', 'batch', 'father_phone', 'problems']);
    expect(back.records).toHaveLength(1);
    expect(back.records[0]?.cells.slice(0, 3)).toEqual(['Vikram', 'Std 77', '12345']);
    expect(back.records[0]?.cells[3]).toContain('Std 77');
    expect(back.records[0]?.cells[3]).toContain("Father's phone");
  });
});

describe('files we hand back', () => {
  it('the template reads back with every column recognised and two example rows', () => {
    const p = parseCsv(templateCsv('2026-12-13'));
    expect(p.records).toHaveLength(2);
    const m = autoMap(p.headers);
    expect(mappingProblem(m)).toBeNull();
    expect(Object.values(m).every((v) => v !== null)).toBe(true);
    expect(p.records[0]?.cells[12]).toBe('12 MG Road, Pune');
    expect(p.records[0]?.cells[8]).toBe('2026-12-13');
  });

  it('example batch is not a real batch name, so left-over examples cannot become students', () => {
    const p = parseCsv(templateCsv('2026-12-13'));
    expect(p.records[0]?.cells[1]).toMatch(/replace/i);
  });

  it('pairs each created login with the phone it should be sent to, father first', () => {
    const sent: ImportPayload[] = [
      { fatherPhone: '', motherPhone: '9123456780', altPhone: '' },
      { fatherPhone: '9876543210', motherPhone: '9123456780' },
      { fatherPhone: '', motherPhone: '', altPhone: '' },
    ];
    const created = ['Asha', 'Dev', 'Ravi'].map((name, i) => ({
      student: {
        id: `s${i}`,
        admissionNo: `IQ000${i}`,
        name,
        status: 'active' as const,
        batches: [],
      },
      credentials: { loginId: `IQ000${i}`, tempPassword: `pass${i}` },
    }));
    const logins = createdLogins({ created }, sent);
    expect(logins.map((l) => l.phone)).toEqual(['9123456780', '9876543210', null]);

    const csv = parseCsv(credentialsCsv(logins));
    expect(csv.headers).toEqual(['name', 'login_id', 'temporary_password', 'parent_phone']);
    expect(csv.records[1]?.cells).toEqual(['Dev', 'IQ0001', 'pass1', '9876543210']);
  });
});
