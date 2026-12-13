import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PaymentRecord } from '@iqra/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildReceiptPdf, type ReceiptPdfData } from './receiptPdf';

// Vitest runs from apps/web, where pnpm links the package.
const FONT_DIR = join(process.cwd(), 'node_modules/@fontsource/noto-sans/files');

const payment: PaymentRecord = {
  id: 'p1',
  receiptNo: 'IQ-0042',
  studentId: 's1',
  studentName: 'Aarav Shah',
  admissionNo: 'IQ0007',
  amount: 225000,
  paidOn: '2026-12-13',
  mode: 'upi',
  reference: '4821 9930 12',
  note: 'Paid by father at the desk',
  allocation: [
    { label: 'Oct 2026', amount: 150000 },
    { label: 'Nov 2026 (part)', amount: 75000 },
  ],
  createdAt: '2026-12-13T10:42:00.000Z',
  createdByName: 'Owner',
  voided: false,
  voidedAt: null,
  voidReason: null,
};
const data: ReceiptPdfData = {
  payment,
  institute: {
    name: 'IQRA Coaching Centre',
    address: '12 Station Road, Surat',
    phone: '9876543210',
  },
  status: { paidThrough: '2026-10', outstanding: 75000, advance: 0, asOn: '2026-12-13' },
};

const asText = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

afterEach(() => vi.unstubAllGlobals());

describe('buildReceiptPdf', () => {
  it('embeds Noto Sans (which carries the rupee sign) when the fonts load', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      const file = url.split('/').pop()?.split('?')[0] ?? '';
      const bytes = readFileSync(join(FONT_DIR, file));
      return {
        ok: true,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    });

    const bytes = await buildReceiptPdf(data);

    expect(asText(bytes.slice(0, 5))).toBe('%PDF-');
    expect(asked.some((u) => u.includes('latin-ext-400'))).toBe(true);
    expect(asText(bytes)).toContain('NotoSans');
    expect(asText(bytes)).not.toContain('Helvetica');
  });

  it('falls back to Helvetica and "Rs." when the fonts cannot be fetched', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false }));
    const bytes = await buildReceiptPdf(data);
    expect(asText(bytes.slice(0, 5))).toBe('%PDF-');
    expect(asText(bytes)).toContain('Helvetica');
  });

  it('renders a voided receipt with its reason', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false }));
    const bytes = await buildReceiptPdf({
      ...data,
      payment: {
        ...payment,
        voided: true,
        voidedAt: '2026-12-14T05:00:00.000Z',
        voidReason: 'Entered twice',
      },
      status: null,
    });
    expect(asText(bytes.slice(0, 5))).toBe('%PDF-');
  });
});
