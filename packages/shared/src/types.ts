/**
 * API contract: the exact JSON shapes the server returns and the web app consumes.
 * Server services must return these types; the web client reads them through the typed
 * Hono client. Money is integer paise; dates are 'YYYY-MM-DD' (IST); periods are 'YYYY-MM';
 * instants are ISO-8601 UTC strings.
 */

import type { Role } from './permissions';
import type { AttendanceStatus, PaymentMode } from './schemas';

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

// ---------------------------------------------------------------- identity
export interface AuthUser {
  id: string;
  role: Role;
  name: string;
  loginId: string;
  mustChangePassword: boolean;
}

export interface InstituteInfo {
  name: string;
  tagline: string | null;
  phone: string | null;
  address: string | null;
  receiptPrefix: string;
  admissionPrefix: string;
  feeDueDay: number;
  upiId: string | null;
}

export interface MeResponse {
  user: AuthUser;
  institute: InstituteInfo;
  /** Family users: their linked students. Everyone else: []. */
  students: StudentSummary[];
}

export interface Credentials {
  loginId: string;
  /** Shown exactly once; only the hash is stored. */
  tempPassword: string;
}

export interface UserListItem {
  id: string;
  role: Role;
  name: string;
  loginId: string;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------- academics
export interface AcademicYear {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
}

export interface Batch {
  id: string;
  academicYearId: string;
  academicYearLabel: string;
  name: string;
  monthlyFee: number;
  active: boolean;
  /** Active enrollments. */
  studentCount: number;
}

// ---------------------------------------------------------------- students
export interface StudentBatchRef {
  id: string;
  name: string;
}

export interface StudentSummary {
  id: string;
  admissionNo: string;
  name: string;
  status: 'active' | 'inactive';
  /** Batches with an active enrollment. */
  batches: StudentBatchRef[];
}

export interface StudentListItem extends StudentSummary {
  fatherName: string | null;
  fatherPhone: string | null;
  motherName: string | null;
  motherPhone: string | null;
  /** Phone of the `primaryContact` parent, falling back to any available number. */
  contactPhone: string | null;
  /** Owner only (fees:manage). Undefined for staff. */
  outstanding?: number;
}

export interface StudentDetail extends StudentSummary {
  gender: 'male' | 'female' | 'other' | null;
  dob: string | null;
  school: string | null;
  address: string | null;
  fatherName: string | null;
  fatherPhone: string | null;
  motherName: string | null;
  motherPhone: string | null;
  altPhone: string | null;
  primaryContact: 'father' | 'mother';
  joinedOn: string;
  notes: string | null;
  /** The family login id (same as admissionNo). Owner/staff only. */
  loginId?: string;
  enrollments: {
    id: string;
    batchId: string;
    batchName: string;
    academicYearLabel: string;
    status: 'active' | 'completed' | 'withdrawn';
    joinedOn: string;
  }[];
}

export interface StudentCreated {
  student: StudentDetail;
  credentials: Credentials;
}

export interface ImportPreviewRow {
  /** 1-based row number in the uploaded file (excluding header). */
  row: number;
  ok: boolean;
  errors: string[];
  warnings: string[];
  name: string;
  batch: string;
}
export interface ImportPreview {
  rows: ImportPreviewRow[];
  okCount: number;
  errorCount: number;
}
export interface ImportResult {
  created: { student: StudentSummary; credentials: Credentials }[];
}

// ---------------------------------------------------------------- fees
export type ChargeStatus = 'paid' | 'partial' | 'unpaid';

export interface StatementLine {
  chargeId: string;
  period: string | null;
  label: string;
  dueOn: string;
  amount: number;
  paid: number;
  remaining: number;
  status: ChargeStatus;
  /** unpaid/partial AND dueOn is before today (IST). */
  overdue: boolean;
}

export interface FeeSummary {
  /** Sum of all non-voided charges, including future months. */
  totalCharged: number;
  /** Sum of non-voided charges with dueOn <= today. */
  dueToDate: number;
  /** Sum of non-voided payments. */
  paid: number;
  /** max(0, dueToDate - paid): what is owed right now. */
  outstanding: number;
  /** max(0, paid - dueToDate): money paid ahead of schedule. */
  advance: number;
  /** Last monthly period fully covered by payments, or null if none. */
  paidThrough: string | null;
  /** Count of charges that are overdue (unpaid/partial and dueOn < today). */
  overdueMonths: number;
  oldestOverdueOn: string | null;
  /** First charge not fully paid, regardless of whether it is due yet. */
  nextDue: { dueOn: string; label: string; remaining: number } | null;
}

export interface PaymentAllocation {
  label: string;
  amount: number;
}

export interface PaymentRecord {
  id: string;
  receiptNo: string;
  studentId: string;
  studentName: string;
  admissionNo: string;
  amount: number;
  paidOn: string;
  mode: PaymentMode;
  reference: string | null;
  note: string | null;
  /** Snapshot taken when the payment was recorded. Never recomputed. */
  allocation: PaymentAllocation[];
  /** Money beyond all existing charges at the time (advance). */
  createdAt: string;
  createdByName: string | null;
  voided: boolean;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface FeePlanInfo {
  id: string;
  academicYearId: string;
  academicYearLabel: string;
  monthlyFee: number;
  firstPeriod: string;
  lastPeriod: string;
}

export interface FeeStatement {
  student: StudentSummary;
  plan: FeePlanInfo | null;
  summary: FeeSummary;
  /** Non-voided charges ordered by dueOn. */
  lines: StatementLine[];
  voidedCharges: {
    id: string;
    label: string;
    amount: number;
    dueOn: string;
    voidReason: string | null;
  }[];
  /** All payments (including voided, flagged), newest first. */
  payments: PaymentRecord[];
  institute: { name: string; phone: string | null; address: string | null; upiId: string | null };
}

export interface PaymentCreated {
  payment: PaymentRecord;
  summary: FeeSummary;
}

export interface DuesRow {
  studentId: string;
  admissionNo: string;
  name: string;
  batches: string[];
  outstanding: number;
  overdueMonths: number;
  oldestOverdueOn: string | null;
  paidThrough: string | null;
  advance: number;
  contactName: string | null;
  contactPhone: string | null;
}
export interface DuesResponse {
  items: DuesRow[];
  totals: { outstanding: number; students: number };
}

export interface FeeDashboard {
  today: string;
  month: string;
  collectedToday: number;
  collectedThisMonth: number;
  totalOutstanding: number;
  studentsWithDues: number;
  /** Students with at least one overdue month. */
  overdueStudents: number;
  recentPayments: PaymentRecord[];
}

// ---------------------------------------------------------------- attendance
export interface RosterEntry {
  studentId: string;
  admissionNo: string;
  name: string;
  /** Existing mark for this session, or null when the session is new / student unmarked. */
  status: AttendanceStatus | null;
  contactName: string | null;
  contactPhone: string | null;
}

export interface RosterResponse {
  batch: { id: string; name: string };
  date: string;
  slot: number;
  session: {
    id: string;
    title: string | null;
    takenByName: string | null;
    updatedAt: string;
  } | null;
  /** False when the caller may only view (e.g. staff on a past date). */
  editable: boolean;
  lockedReason: string | null;
  students: RosterEntry[];
}

export interface AttendanceOverview {
  date: string;
  batches: {
    batchId: string;
    name: string;
    studentCount: number;
    /** True when at least one session exists for this batch on `date`. */
    marked: boolean;
    present: number;
    absent: number;
    late: number;
    excused: number;
  }[];
}

export interface StudentAttendance {
  /** 'YYYY-MM' */
  month: string;
  days: { date: string; status: AttendanceStatus; batchName: string; title: string | null }[];
  totals: { P: number; A: number; L: number; E: number; total: number; percent: number | null };
}

// ---------------------------------------------------------------- exams
export interface ExamSubject {
  id: string;
  name: string;
  maxMarks: number;
}

export interface ExamListItem {
  id: string;
  title: string;
  heldOn: string;
  batchId: string;
  batchName: string;
  status: 'draft' | 'published';
  subjectCount: number;
  maxTotal: number;
  /** Students with at least one mark entered. */
  markedCount: number;
  /** Students with every subject entered (a mark or absent). Never more than markedCount. */
  completeCount: number;
  studentCount: number;
}

export interface ExamDetail {
  exam: ExamListItem;
  subjects: ExamSubject[];
  students: {
    studentId: string;
    admissionNo: string;
    name: string;
    /** Keyed by ExamSubject.id. Missing key = nothing entered. */
    marks: Record<string, { marks: number | null; absent: boolean }>;
  }[];
}

export interface ResultRow {
  /** Standard competition rank (1,2,2,4). null when the student has no marks / was absent throughout. */
  rank: number | null;
  studentId: string;
  admissionNo: string;
  name: string;
  total: number;
  percent: number | null;
  perSubject: { examSubjectId: string; marks: number | null; absent: boolean; maxMarks: number }[];
}

export interface ExamResults {
  exam: ExamListItem;
  subjects: ExamSubject[];
  rows: ResultRow[];
  stats: { count: number; average: number | null; highest: number | null; maxTotal: number };
}

export interface StudentResult {
  exam: { id: string; title: string; heldOn: string; batchName: string };
  subjects: {
    examSubjectId: string;
    name: string;
    maxMarks: number;
    marks: number | null;
    absent: boolean;
  }[];
  total: number;
  maxTotal: number;
  percent: number | null;
  rank: number | null;
  /** Number of ranked students in the batch for this exam. */
  rankedOf: number;
  classAverage: number | null;
  highestTotal: number | null;
}

// ---------------------------------------------------------------- notices
export interface Notice {
  id: string;
  title: string;
  body: string;
  audience: 'all' | 'batch';
  batchId: string | null;
  batchName: string | null;
  pinned: boolean;
  expiresOn: string | null;
  /** Owner/staff list includes expired notices (flagged); family list never does. */
  expired: boolean;
  createdAt: string;
  createdByName: string | null;
}

// ---------------------------------------------------------------- audit
export interface AuditEntry {
  id: string;
  at: string;
  actorName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
}
