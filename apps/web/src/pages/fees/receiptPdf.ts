import latinRegular from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url';
import latinBold from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff?url';
import extRegular from '@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff?url';
import extBold from '@fontsource/noto-sans/files/noto-sans-latin-ext-700-normal.woff?url';
import { formatDate, formatINR, type PaymentRecord, periodLabel } from '@iqra/shared';
import fontkit from '@pdf-lib/fontkit';
import {
  concatTransformationMatrix,
  PageSizes,
  PDFDocument,
  type PDFFont,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
} from 'pdf-lib';
import {
  amountInWords,
  describeAllocation,
  formatInstant,
  formatInstantDate,
  KIND_TEXT,
  MODE_LABEL,
} from './receiptFormat';

/**
 * Client-side A5 receipt. This module is imported lazily (on "Download PDF") so pdf-lib, fontkit
 * and the font files stay out of the main bundle.
 */
export interface ReceiptPdfData {
  payment: PaymentRecord;
  institute: { name: string; address: string | null; phone: string | null };
  /** Where the account stands on `asOn`. Left out for voided receipts. */
  status: { paidThrough: string | null; outstanding: number; advance: number; asOn: string } | null;
}

const hex = (r: number, g: number, b: number) => rgb(r / 255, g / 255, b / 255);
const COLOR = {
  navy: hex(15, 31, 61),
  ink: hex(70, 80, 102),
  faint: hex(122, 130, 150),
  line: hex(211, 199, 171),
  paper: hex(242, 234, 219),
  marigold: hex(248, 205, 92),
  leaf: hex(31, 122, 77),
  pen: hex(194, 59, 43),
};

interface Face {
  font: PDFFont;
  has: Set<number>;
}
interface Fonts {
  regular: Face[];
  bold: Face[];
  rupee: string;
}

const face = (font: PDFFont): Face => ({ font, has: new Set(font.getCharacterSet()) });

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Noto Sans (the rupee sign lives in its latin-ext file); Helvetica and "Rs." if the fonts cannot load. */
async function embedFonts(pdf: PDFDocument): Promise<Fonts> {
  try {
    pdf.registerFontkit(fontkit);
    const files = await Promise.all([latinRegular, latinBold, extRegular, extBold].map(fetchBytes));
    const faces = (
      await Promise.all(files.map((bytes) => pdf.embedFont(bytes, { subset: true })))
    ).map(face) as [Face, Face, Face, Face];
    const regular = [faces[0], faces[2]];
    return {
      regular,
      bold: [faces[1], faces[3]],
      rupee: regular.some((f) => f.has.has(0x20b9)) ? '₹' : 'Rs. ',
    };
  } catch {
    const [regular, bold] = await Promise.all([
      pdf.embedFont(StandardFonts.Helvetica),
      pdf.embedFont(StandardFonts.HelveticaBold),
    ]);
    return { regular: [face(regular)], bold: [face(bold)], rupee: 'Rs. ' };
  }
}

interface TextOpts {
  x: number;
  y: number;
  size: number;
  color?: ReturnType<typeof rgb>;
  bold?: boolean;
  align?: 'left' | 'right' | 'center';
  opacity?: number;
}

/** Drawing helpers over one page. Each character uses the first font in the stack that has it. */
function pen(page: PDFPage, fonts: Fonts) {
  const runs = (s: string, bold = false) => {
    const stack = bold ? fonts.bold : fonts.regular;
    const out: { font: PDFFont; text: string }[] = [];
    for (const ch of s) {
      const known = stack.find((f) => f.has.has(ch.codePointAt(0) as number));
      const font = (known ?? (stack[0] as Face)).font;
      const text = known ? ch : '?';
      const last = out[out.length - 1];
      if (last && last.font === font) last.text += text;
      else out.push({ font, text });
    }
    return out;
  };
  const width = (s: string, size: number, bold = false) =>
    runs(s, bold).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);

  const text = (s: string, o: TextOpts) => {
    const w = width(s, o.size, o.bold);
    let x = o.align === 'right' ? o.x - w : o.align === 'center' ? o.x - w / 2 : o.x;
    for (const r of runs(s, o.bold)) {
      page.drawText(r.text, {
        x,
        y: o.y,
        size: o.size,
        font: r.font,
        color: o.color ?? COLOR.navy,
        opacity: o.opacity,
      });
      x += r.font.widthOfTextAtSize(r.text, o.size);
    }
    return w;
  };

  const wrap = (s: string, size: number, maxWidth: number, bold = false) => {
    const lines: string[] = [];
    let line = '';
    for (const word of s.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && width(next, size, bold) > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };

  /** `s` cut with an ellipsis so it never runs into the column beside it. */
  const fit = (s: string, size: number, maxWidth: number, bold = false) => {
    let t = s;
    if (width(t, size, bold) <= maxWidth) return t;
    while (t.length > 1 && width(`${t}…`, size, bold) > maxWidth) t = t.slice(0, -1);
    return `${t}…`;
  };

  /** Rubber-stamp: a rotated outlined word centred on (cx, cy). */
  const stamp = (word: string, cx: number, cy: number, color: ReturnType<typeof rgb>) => {
    const size = 20;
    const w = width(word, size, true) + 18;
    const h = size + 12;
    const angle = (-8 * Math.PI) / 180;
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(
        Math.cos(angle),
        Math.sin(angle),
        -Math.sin(angle),
        Math.cos(angle),
        cx,
        cy,
      ),
    );
    page.drawRectangle({
      x: -w / 2,
      y: -h / 2,
      width: w,
      height: h,
      borderColor: color,
      borderWidth: 2.5,
      borderOpacity: 0.85,
    });
    text(word, { x: 0, y: -size * 0.33, size, bold: true, color, align: 'center', opacity: 0.85 });
    page.pushOperators(popGraphicsState());
  };

  return { text, width, wrap, fit, stamp };
}

export async function buildReceiptPdf({
  payment,
  institute,
  status,
}: ReceiptPdfData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Receipt ${payment.receiptNo}`);
  pdf.setAuthor(institute.name);
  pdf.setCreator('IQRA');
  const fonts = await embedFonts(pdf);
  const money = (paise: number) => formatINR(paise).replace('₹', fonts.rupee);

  const [W, H] = PageSizes.A5;
  const M = 34;
  const right = W - M;
  const page = pdf.addPage([W, H]);
  const p = pen(page, fonts);
  const rule = (y: number, dashed = false) =>
    page.drawLine({
      start: { x: M, y },
      end: { x: right, y },
      thickness: 0.8,
      color: COLOR.line,
      dashArray: dashed ? [3, 3] : undefined,
    });
  const label = (s: string, x: number, y: number, align: TextOpts['align'] = 'left') =>
    p.text(s.toUpperCase(), { x, y, size: 7.5, bold: true, color: COLOR.faint, align });

  // Header: institute on the left, receipt number on the right.
  page.drawRectangle({ x: 0, y: H - 10, width: W, height: 10, color: COLOR.navy });
  const numberWidth = p.width(payment.receiptNo, 17, true);
  let y = H - 44;
  for (const line of p.wrap(institute.name, 17, right - M - numberWidth - 14, true)) {
    page.drawRectangle({
      x: M - 2,
      y: y - 3,
      width: p.width(line, 17, true) + 4,
      height: 8,
      color: COLOR.marigold,
    });
    p.text(line, { x: M, y, size: 17, bold: true });
    y -= 20;
  }
  y += 4;
  for (const line of [
    ...p.wrap(institute.address ?? '', 8.5, right - M),
    ...(institute.phone ? [`Phone: ${institute.phone}`] : []),
  ]) {
    y -= 11.5;
    p.text(line, { x: M, y, size: 8.5, color: COLOR.ink });
  }
  label('Receipt', right, H - 34, 'right');
  p.text(payment.receiptNo, { x: right, y: H - 54, size: 17, bold: true, align: 'right' });
  y = Math.min(y, H - 70) - 12;
  rule(y);

  if (payment.voided) {
    y -= 18;
    const when = payment.voidedAt ? ` on ${formatInstantDate(payment.voidedAt)}` : '';
    p.text(`VOIDED${when}`, { x: M, y, size: 9.5, bold: true, color: COLOR.pen });
    for (const line of p.wrap(`Reason: ${payment.voidReason ?? ''}`, 9, right - M)) {
      y -= 12;
      p.text(line, { x: M, y, size: 9, color: COLOR.pen });
    }
  }

  // Who and when.
  y -= 26;
  label('Received from', M, y);
  label('Date', right, y, 'right');
  p.text(p.fit(payment.studentName, 13, 240, true), { x: M, y: y - 17, size: 13, bold: true });
  p.text(`Admission no. ${payment.admissionNo}`, { x: M, y: y - 30, size: 9, color: COLOR.ink });
  p.text(formatDate(payment.paidOn), { x: right, y: y - 17, size: 11, bold: true, align: 'right' });

  // The amount, in figures and words.
  y -= 66;
  label('Amount received', M, y);
  const amount = money(payment.amount);
  const amountColor = payment.voided ? COLOR.faint : COLOR.navy;
  const amountWidth = p.text(amount, { x: M, y: y - 30, size: 28, bold: true, color: amountColor });
  if (payment.voided) {
    page.drawLine({
      start: { x: M, y: y - 21 },
      end: { x: M + amountWidth, y: y - 21 },
      thickness: 2,
      color: COLOR.pen,
    });
  }
  p.stamp(
    payment.voided ? 'VOID' : 'PAID',
    right - 62,
    y - 18,
    payment.voided ? COLOR.pen : COLOR.leaf,
  );
  y -= 50;
  for (const line of p.wrap(amountInWords(payment.amount), 9, right - M)) {
    p.text(line, { x: M, y, size: 9, color: COLOR.ink });
    y -= 12;
  }
  const reference = payment.reference ? `  ·  Ref ${payment.reference}` : '';
  p.text(`Paid by ${MODE_LABEL[payment.mode]}${reference}`, { x: M, y: y - 6, size: 9.5 });
  y -= 30;
  rule(y, true);

  // What the money covered: the snapshot taken when it was recorded.
  y -= 20;
  label('This payment covers', M, y);
  for (const line of describeAllocation(payment.allocation)) {
    y -= 18;
    p.text(p.fit(line.label, 10.5, 140), { x: M, y, size: 10.5 });
    p.text(KIND_TEXT[line.kind], { x: M + 150, y, size: 8.5, color: COLOR.faint });
    p.text(money(line.amount), { x: right, y, size: 10.5, bold: true, align: 'right' });
  }

  if (status) {
    y -= 16;
    page.drawRectangle({ x: M, y: y - 44, width: right - M, height: 44, color: COLOR.paper });
    label(`Account as on ${formatDate(status.asOn)}`, M + 10, y - 14);
    p.text(
      status.paidThrough
        ? `Paid through ${periodLabel(status.paidThrough)}`
        : 'No month fully paid yet',
      {
        x: M + 10,
        y: y - 32,
        size: 10.5,
        bold: true,
      },
    );
    const owed = status.outstanding > 0;
    p.text(
      owed
        ? `Balance due ${money(status.outstanding)}`
        : status.advance > 0
          ? `Advance ${money(status.advance)}`
          : 'No balance due',
      {
        x: right - 10,
        y: y - 32,
        size: 10.5,
        bold: true,
        color: owed ? COLOR.pen : COLOR.leaf,
        align: 'right',
      },
    );
    y -= 44;
  }

  if (payment.note) {
    y -= 8;
    for (const line of p.wrap(`Note: ${payment.note}`, 9, right - M)) {
      y -= 14;
      p.text(line, { x: M, y, size: 9, color: COLOR.ink });
    }
  }

  // Footer.
  rule(56);
  const by = payment.createdByName ? `Recorded by ${payment.createdByName}, ` : 'Recorded ';
  p.text(`${by}${formatInstant(payment.createdAt)}`, { x: M, y: 42, size: 8, color: COLOR.faint });
  p.text('Computer-generated receipt. No signature needed.', {
    x: M,
    y: 30,
    size: 8,
    color: COLOR.faint,
  });

  return pdf.save({ useObjectStreams: false });
}
