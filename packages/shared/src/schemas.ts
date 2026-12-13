import { z } from 'zod';
import { isValidDate, isValidPeriod } from './dates';

// ---------- primitives ----------
export const dateStr = z.string().refine(isValidDate, 'Enter a valid date');
export const periodStr = z.string().refine(isValidPeriod, 'Enter a valid month');
export const paise = z.number().int().positive('Enter an amount above zero').max(10_000_000_00);
const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Accepts "98765 43210", "+91 98765 43210", "09876543210"; yields 10 digits. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'));
// `.nullish()` (not a z.undefined() union member) is what lets a key be omitted from the body.
const optPhone = z
  .union([z.literal(''), phoneSchema])
  .nullish()
  .transform((v) => (v ? v : null));
const optDate = z
  .union([z.literal(''), dateStr])
  .nullish()
  .transform((v) => v || null);

export const PAYMENT_MODES = ['cash', 'upi', 'bank', 'cheque', 'other'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const ATTENDANCE_STATUSES = ['P', 'A', 'L', 'E'] as const; // Present, Absent, Late, Excused
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

// ---------- auth ----------
export const loginSchema = z.object({
  loginId: z.string().trim().min(1, 'Enter your ID'),
  password: z.string().min(1, 'Enter your password'),
});
export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Use at most 72 characters');
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password'),
  newPassword: passwordSchema,
});

// ---------- institute & academics ----------
export const instituteSchema = z.object({
  name: text(80).min(2, 'Enter the institute name'),
  tagline: optText(120),
  phone: optPhone,
  address: optText(240),
  receiptPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, '2–8 letters or digits'),
  admissionPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,4}$/, '2–4 letters'),
  feeDueDay: z.number().int().min(1).max(28),
  upiId: optText(80),
});

export const academicYearSchema = z
  .object({ startsOn: dateStr, endsOn: dateStr })
  .refine((v) => v.endsOn > v.startsOn, { message: 'End must be after start', path: ['endsOn'] });

export const batchSchema = z.object({
  academicYearId: z.string().min(1),
  name: text(60).min(1, 'Enter a batch name'),
  monthlyFee: z.number().int().min(0).max(10_000_000_00),
  active: z.boolean().default(true),
});
// `active` is re-declared without batchSchema's default: Zod 4 applies defaults inside
// .partial(), so a bare rename would otherwise reactivate a deactivated batch.
export const batchUpdateSchema = batchSchema
  .omit({ academicYearId: true })
  .extend({ active: z.boolean() })
  .partial();

// ---------- students ----------
const studentFields = {
  name: text(80).min(2, 'Enter the student name'),
  // '' is what an empty CSV cell or an unselected <select> sends.
  gender: z
    .union([z.literal(''), z.enum(['male', 'female', 'other'])])
    .nullish()
    .transform((v) => v || null),
  dob: optDate,
  school: optText(80),
  address: optText(240),
  fatherName: optText(80),
  fatherPhone: optPhone,
  motherName: optText(80),
  motherPhone: optPhone,
  altPhone: optPhone,
  primaryContact: z.enum(['father', 'mother']).default('father'),
  notes: optText(500),
};
const hasPhone = (v: { fatherPhone: unknown; motherPhone: unknown; altPhone: unknown }) =>
  Boolean(v.fatherPhone || v.motherPhone || v.altPhone);
const phoneRule = { message: 'Add at least one parent phone number', path: ['fatherPhone'] };

export const studentCreateSchema = z
  .object({
    ...studentFields,
    joinedOn: optDate,
    batchId: z.string().min(1, 'Choose a batch'),
    monthlyFee: z.number().int().min(0).max(10_000_000_00).nullish(),
  })
  .refine(hasPhone, phoneRule);

// `primaryContact` is re-declared without its default: Zod 4 applies defaults inside .partial(),
// so any PATCH would otherwise reset the primary contact to 'father'.
export const studentUpdateSchema = z
  .object({
    ...studentFields,
    primaryContact: z.enum(['father', 'mother']),
    status: z.enum(['active', 'inactive']),
  })
  .partial();

export const enrollSchema = z.object({ batchId: z.string().min(1) });

export const importRowSchema = z
  .object({
    name: studentFields.name,
    batch: text(60).min(1, 'Batch is required'),
    gender: studentFields.gender,
    dob: studentFields.dob,
    school: studentFields.school,
    address: studentFields.address,
    fatherName: studentFields.fatherName,
    fatherPhone: studentFields.fatherPhone,
    motherName: studentFields.motherName,
    motherPhone: studentFields.motherPhone,
    altPhone: studentFields.altPhone,
    monthlyFee: z.number().int().min(0).max(10_000_000_00).nullish(),
    joinedOn: optDate,
  })
  .refine(hasPhone, phoneRule);
export const importSchema = z.object({ rows: z.array(z.unknown()).min(1).max(500) });

// ---------- users ----------
export const staffCreateSchema = z.object({ name: text(80).min(2), phone: phoneSchema });
export const userUpdateSchema = z.object({
  name: text(80).min(2).optional(),
  active: z.boolean().optional(),
  role: z.enum(['owner', 'staff']).optional(),
});

// ---------- fees ----------
export const feePlanSchema = z.object({
  monthlyFee: z.number().int().min(0).max(10_000_000_00),
  effectiveFrom: periodStr,
  academicYearId: z.string().min(1).optional(),
});
export const chargeSchema = z.object({
  label: text(80).min(2, 'Describe the charge'),
  amount: paise,
  dueOn: dateStr,
});
export const voidSchema = z.object({ reason: text(200).min(3, 'Give a short reason') });
export const paymentSchema = z.object({
  studentId: z.string().min(1, 'Choose a student'),
  amount: paise,
  paidOn: dateStr,
  mode: z.enum(PAYMENT_MODES),
  reference: optText(60),
  note: optText(200),
});

// ---------- attendance ----------
export const attendanceSaveSchema = z.object({
  batchId: z.string().min(1),
  date: dateStr,
  slot: z.number().int().min(1).max(6).default(1),
  title: optText(40),
  marks: z
    .array(z.object({ studentId: z.string().min(1), status: z.enum(ATTENDANCE_STATUSES) }))
    .min(1),
});

// ---------- exams ----------
export const examSchema = z.object({
  batchId: z.string().min(1, 'Choose a batch'),
  title: text(80).min(2, 'Enter an exam title'),
  heldOn: dateStr,
  subjects: z
    .array(
      z.object({
        name: text(40).min(1, 'Subject name'),
        maxMarks: z.number().int().min(1).max(1000),
      }),
    )
    .min(1, 'Add at least one subject')
    .max(12),
});
export const marksSaveSchema = z.object({
  entries: z
    .array(
      z.object({
        examSubjectId: z.string().min(1),
        studentId: z.string().min(1),
        marks: z.number().min(0).max(1000).nullable(),
        absent: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(3000),
});

// ---------- notices & push ----------
export const noticeSchema = z
  .object({
    title: text(100).min(2, 'Enter a title'),
    body: text(2000).min(2, 'Write the notice'),
    audience: z.enum(['all', 'batch']),
    batchId: z.string().nullish(),
    pinned: z.boolean().default(false),
    expiresOn: optDate,
  })
  .refine((v) => v.audience === 'all' || Boolean(v.batchId), {
    message: 'Choose a batch',
    path: ['batchId'],
  });

export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(600),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
