import { importRowSchema, phoneSchema } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import {
  autoMap,
  CsvError,
  duplicateHeaders,
  MAX_ROWS,
  mappingProblem,
  normaliseDate,
  parseCsv,
  prepareRows,
} from './csv';
import { IMPORT_FIELDS, type Mapping } from './importFields';

const none = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, null])) as Mapping;
const map = (m: Partial<Mapping>): Mapping => ({ ...none, ...m });

describe('parseCsv', () => {
  it('reads headers and rows, trimming every cell', () => {
    const p = parseCsv('name,batch\n  Asha Rao , Std 9 \nVikram,Std 10\n');
    expect(p.headers).toEqual(['name', 'batch']);
    expect(p.records.map((r) => r.cells)).toEqual([
      ['Asha Rao', 'Std 9'],
      ['Vikram', 'Std 10'],
    ]);
  });

  it('drops the byte-order mark Excel adds, so the first header still matches', () => {
    const p = parseCsv('﻿name,batch\nAsha,Std 9');
    expect(p.headers[0]).toBe('name');
    expect(autoMap(p.headers).name).toBe(0);
  });

  it('keeps commas, quotes and line breaks inside quoted cells', () => {
    const p = parseCsv(
      'name,address\n"Rao, Asha","12 MG Road, Pune"\n"Dev ""DJ"" Patel","Flat 4\nSector 9"',
    );
    expect(p.records[0]?.cells).toEqual(['Rao, Asha', '12 MG Road, Pune']);
    expect(p.records[1]?.cells).toEqual(['Dev "DJ" Patel', 'Flat 4\nSector 9']);
  });

  it('handles Windows line endings', () => {
    expect(parseCsv('name,batch\r\nAsha,Std 9\r\nVikram,Std 10\r\n').records).toHaveLength(2);
  });

  it('skips blank lines and rows of only commas, but numbers rows like the spreadsheet does', () => {
    const p = parseCsv('name,batch\n\nAsha,Std 9\n,\n   ,  \nVikram,Std 10\n\n');
    expect(p.records.map((r) => [r.rowNo, r.cells[0]])).toEqual([
      [3, 'Asha'],
      [6, 'Vikram'],
    ]);
  });

  it('finds the header below leading blank lines', () => {
    const p = parseCsv('\n\nname,batch\nAsha,Std 9');
    expect(p.headers).toEqual(['name', 'batch']);
    expect(p.records[0]?.rowNo).toBe(4);
  });

  it('counts a quoted multi-line cell as one spreadsheet row', () => {
    const p = parseCsv('name,address\n"A","x\ny"\nB,z');
    expect(p.records.map((r) => r.rowNo)).toEqual([2, 3]);
  });

  it('refuses an empty file, a header with no students, and an unclosed quote', () => {
    expect(() => parseCsv('')).toThrow(CsvError);
    expect(() => parseCsv('\n \n')).toThrow('empty');
    expect(() => parseCsv('name,batch\n')).toThrow('no students');
    expect(() => parseCsv('name,batch\n"Asha,Std 9\nVikram,Std 10')).toThrow('never closed');
  });

  it('refuses more rows than the API accepts, and says how many there were', () => {
    const rows = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `S${i},Std 9`).join('\n');
    expect(() => parseCsv(`name,batch\n${rows}`)).toThrow(`${MAX_ROWS + 1} students`);
    const exact = Array.from({ length: MAX_ROWS }, (_, i) => `S${i},Std 9`).join('\n');
    expect(parseCsv(`name,batch\n${exact}`).records).toHaveLength(MAX_ROWS);
  });
});

describe('autoMap', () => {
  it('matches the template headers', () => {
    const m = autoMap(IMPORT_FIELDS.map((f) => f.column));
    IMPORT_FIELDS.forEach((f, i) => {
      expect(m[f.key]).toBe(i);
    });
  });

  it('ignores case, spaces and punctuation', () => {
    const m = autoMap(['  STUDENT NAME ', 'Batch', 'Father-Phone', 'Date Of Birth']);
    expect(m).toMatchObject({ name: 0, batch: 1, fatherPhone: 2, dob: 3 });
  });

  it('understands common aliases such as "parent phone" and "mobile"', () => {
    expect(autoMap(['Name', 'Class', 'Parent Phone']).fatherPhone).toBe(2);
    expect(autoMap(['Name', 'Class', 'Mobile']).fatherPhone).toBe(2);
    expect(autoMap(['Name', 'Class', 'Fee per month']).monthlyFee).toBe(2);
    expect(autoMap(['Name', 'Class', 'Alternate Mobile']).altPhone).toBe(2);
  });

  it('lets an exact template column beat a loose alias', () => {
    const m = autoMap(['name', 'batch', 'phone', 'father_phone']);
    expect(m.fatherPhone).toBe(3);
  });

  it('uses the first of two columns with the same name and reports the duplicate', () => {
    const headers = ['name', 'batch', 'phone', 'Phone'];
    expect(autoMap(headers).fatherPhone).toBe(2);
    expect(duplicateHeaders(headers)).toEqual(['Phone']);
    expect(duplicateHeaders(['a', 'b', ''])).toEqual([]);
  });

  it('leaves fields it cannot find as null, and never maps one column to two fields', () => {
    const m = autoMap(['name', 'batch', 'favourite colour']);
    expect(m.fatherPhone).toBeNull();
    const used = Object.values(m).filter((v) => v !== null);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe('mappingProblem', () => {
  it('needs a name, a batch and at least one phone', () => {
    expect(mappingProblem(map({ batch: 1, altPhone: 2 }))).toMatch(/name/);
    expect(mappingProblem(map({ name: 0, altPhone: 2 }))).toMatch(/batch/);
    expect(mappingProblem(map({ name: 0, batch: 1 }))).toMatch(/phone/);
    expect(mappingProblem(map({ name: 0, batch: 1, motherPhone: 3 }))).toBeNull();
  });
});

describe('prepareRows', () => {
  const headers = ['name', 'batch', 'father_phone', 'monthly_fee', 'joined_on', 'dob', 'gender'];
  const prep = (...cells: string[]) =>
    prepareRows(parseCsv(`${headers.join(',')}\n${cells.join(',')}`), autoMap(headers))[0];

  it('normalises phone numbers exactly as the API schema does', () => {
    for (const raw of [
      '98765 43210',
      '+91 98765 43210',
      '09876543210',
      '98765-43210',
      '91 9876543210',
    ]) {
      const row = prepareRows(
        parseCsv(`name,batch,father_phone\nAsha,Std 9,"${raw}"`),
        autoMap(['name', 'batch', 'father_phone']),
      )[0];
      expect(row?.payload.fatherPhone).toBe(phoneSchema.parse(raw));
      expect(row?.payload.fatherPhone).toBe('9876543210');
    }
  });

  it('leaves an invalid phone untouched so the server can explain it', () => {
    expect(prep('Asha', 'Std 9', '12345', '', '', '', '')?.payload.fatherPhone).toBe('12345');
  });

  it('converts the monthly fee from rupees to integer paise', () => {
    expect(prep('Asha', 'Std 9', '9876543210', '1500', '', '', '')?.payload.monthlyFee).toBe(
      150000,
    );
    expect(prep('Asha', 'Std 9', '9876543210', '"1,500.50"', '', '', '')?.payload.monthlyFee).toBe(
      150050,
    );
    expect(prep('Asha', 'Std 9', '9876543210', '₹2000', '', '', '')?.payload.monthlyFee).toBe(
      200000,
    );
    // Empty = "use the batch's fee".
    expect(prep('Asha', 'Std 9', '9876543210', '', '', '', '')?.payload.monthlyFee).toBeNull();
  });

  it('flags a fee that is not an amount instead of silently using the batch fee', () => {
    const row = prep('Asha', 'Std 9', '9876543210', 'fifteen hundred', '', '', '');
    expect(row?.payload.monthlyFee).toBeNull();
    expect(row?.problems).toEqual([expect.stringContaining('monthly_fee: "fifteen hundred"')]);
  });

  it('reads day-first dates and flags dates it cannot read', () => {
    const ok = prep('Asha', 'Std 9', '9876543210', '', '5/4/2026', '21-05-2011', '');
    expect(ok?.payload).toMatchObject({ joinedOn: '2026-04-05', dob: '2011-05-21' });
    expect(ok?.problems).toEqual([]);

    const bad = prep('Asha', 'Std 9', '9876543210', '', '31/02/2026', 'yesterday', '');
    expect(bad?.problems).toHaveLength(2);
    expect(bad?.payload.joinedOn).toBeNull();
  });

  it('accepts M/F/Male/Female/Other in any case, and flags the rest', () => {
    const g = (v: string) => prep('Asha', 'Std 9', '9876543210', '', '', '', v);
    expect(g('M')?.payload.gender).toBe('male');
    expect(g('FEMALE')?.payload.gender).toBe('female');
    expect(g('other')?.payload.gender).toBe('other');
    expect(g('')?.payload.gender).toBe('');
    expect(g('x')?.problems).toEqual([expect.stringContaining('gender:')]);
  });

  it('leaves out fields the file has no column for, and tolerates short rows', () => {
    const rows = prepareRows(
      parseCsv('name,batch,phone\nAsha,Std 9'),
      autoMap(['name', 'batch', 'phone']),
    );
    expect(rows[0]?.payload).toEqual({ name: 'Asha', batch: 'Std 9', fatherPhone: '' });
    expect(Object.keys(rows[0]?.payload ?? {})).not.toContain('dob');
  });

  it('produces rows the API schema accepts', () => {
    const row = prep(
      'Asha Rao',
      'Std 9',
      '+91 98765 43210',
      '1500',
      '05/04/2026',
      '21/05/2011',
      'f',
    );
    const parsed = importRowSchema.safeParse(row?.payload);
    expect(parsed.success).toBe(true);
  });
});

describe('normaliseDate', () => {
  it('only rewrites real day-first dates', () => {
    expect(normaliseDate('05.04.2026')).toBe('2026-04-05');
    expect(normaliseDate('2026-04-05')).toBe('2026-04-05');
    expect(normaliseDate('13/13/2026')).toBe('13/13/2026');
    expect(normaliseDate('')).toBe('');
  });
});
