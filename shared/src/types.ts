export type AccountRole = 'admin' | 'teacher';
export type AccountStatus = 'active' | 'disabled';

export const AUTH_LIMITS = {
  SESSION_DURATION_MS: 12 * 60 * 60 * 1000,
  MIN_PASSWORD_LENGTH: 6,
} as const;

export interface AuthenticatedAccount {
  id: string;
  username: string;
  fullName: string;
  role: AccountRole;
}

export interface LoginResult {
  token: string;
  expiresAt: string;
  account: AuthenticatedAccount;
}

export interface TeacherAccountSummary {
  id: string;
  username: string;
  fullName: string;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BulkTeacherRowInput {
  username: string;
  fullName: string;
  password: string;
  status?: AccountStatus;
}

export interface BulkImportResult {
  importedCount: number;
}

export type GradingPeriodKey =
  | 'pre_midterm'
  | 'midterm'
  | 'post_midterm'
  | 'final';

export type GradingPeriodStatus = 'hidden' | 'open' | 'locked';

export const GRADING_PERIOD_ORDER: readonly GradingPeriodKey[] = [
  'pre_midterm',
  'midterm',
  'post_midterm',
  'final',
];

export const GRADING_PERIOD_LABELS: Record<GradingPeriodKey, string> = {
  pre_midterm: 'ก่อนกลางภาค',
  midterm: 'กลางภาค',
  post_midterm: 'หลังกลางภาค',
  final: 'ปลายภาค',
};

export interface PeriodControl {
  periodKey: GradingPeriodKey;
  status: GradingPeriodStatus;
  updatedAt: string;
}

export interface AcademicTerm {
  id: string;
  academicYear: string;
  termNumber: string;
  displayLabel: string;
  isActive: boolean;
  createdAt: string;
  periodControls: PeriodControl[];
}

export type StudentStatus = 'active' | 'withdrawn';

export interface StudentRecord {
  id: string;
  termId: string;
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
  status: StudentStatus;
}

export interface RoomOption {
  gradeLevel: string;
  room: string;
  activeStudentCount: number;
}

export interface BulkStudentRowInput {
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
  status?: StudentStatus;
}

export type SubmissionStatus = 'not_started' | 'draft' | 'submitted';

export type MaxScoresByPeriod = Record<GradingPeriodKey, number>;
export type OverrideUnlocksByPeriod = Partial<Record<GradingPeriodKey, boolean>>;
export type SubmissionStatusByPeriod = Record<GradingPeriodKey, SubmissionStatus>;
export type SubmittedAtByPeriod = Partial<Record<GradingPeriodKey, string>>;
export type ScoreValuesByPeriod = Record<GradingPeriodKey, number | null>;

export interface VisiblePeriodInfo {
  periodKey: GradingPeriodKey;
  status: Exclude<GradingPeriodStatus, 'hidden'>;
  maxScore: number;
  submissionStatus: SubmissionStatus;
  submittedAt?: string;
}

export interface TeachingAssignmentSummary {
  id: string;
  termId: string;
  teacherId: string;
  teacherName: string;
  gradeLevel: string;
  room: string;
  subjectCode: string;
  subjectName: string;
  maxScores: MaxScoresByPeriod;
  overrideUnlocks: OverrideUnlocksByPeriod;
  submissionStatuses: SubmissionStatusByPeriod;
  submittedAtByPeriod: SubmittedAtByPeriod;
  visiblePeriods: VisiblePeriodInfo[];
  activeStudentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudentScoreRow {
  studentId: string;
  studentCode: string;
  fullName: string;
  seatNumber: number;
  scores: Partial<ScoreValuesByPeriod>;
}

export interface TeachingAssignmentDetail {
  assignment: TeachingAssignmentSummary;
  term: AcademicTerm;
  students: StudentScoreRow[];
}

export interface PeriodCompletionCount {
  enteredCount: number;
  totalActiveCount: number;
}

export interface AdminAssignmentRow {
  assignment: TeachingAssignmentSummary;
  completionByPeriod: Record<GradingPeriodKey, PeriodCompletionCount>;
}

export interface AdminDashboardData {
  term: AcademicTerm;
  items: AdminAssignmentRow[];
}

export interface ConsolidatedExportData {
  term: AcademicTerm;
  gradeLevel: string;
  room: string;
  assignments: TeachingAssignmentDetail[];
}

export interface RoomScoreReportStudent {
  studentId: string;
  studentCode: string;
  fullName: string;
  seatNumber: number;
}

export interface RoomScoreReportAssignment {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  maxScores: MaxScoresByPeriod;
  submissionStatuses: SubmissionStatusByPeriod;
  scoresByStudentId: Record<string, Partial<ScoreValuesByPeriod>>;
}

export interface RoomScoreReportData {
  term: AcademicTerm;
  gradeLevel: string;
  room: string;
  visiblePeriodKeys: GradingPeriodKey[];
  students: RoomScoreReportStudent[];
  assignments: RoomScoreReportAssignment[];
}

export const SCHOOL_LOGO_MAX_DATA_URL_LENGTH = 45_000;
export const SIGNATURE_MAX_DATA_URL_LENGTH = 45_000;
export const DEFAULT_DIRECTOR_TITLE = 'ผู้อำนวยการโรงเรียน';

export interface SchoolProfile {
  schoolName: string;
  logoDataUrl: string | null;
  directorName: string;
  directorTitle: string;
}

export interface TeacherSignatureEntry {
  teacherId: string;
  fullName: string;
  status: AccountStatus;
  signatureDataUrl: string | null;
}

export interface SignatureDirectory {
  directorSignatureDataUrl: string | null;
  teachers: TeacherSignatureEntry[];
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_DISABLED'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR';

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorPayload };

/** Validates an optional school logo Data URL across GAS and in-memory clients. */
export function validateSchoolLogoDataUrl(
  logoDataUrl: string | null,
): string | null {
  if (logoDataUrl === null || logoDataUrl.trim() === '') {
    return null;
  }
  const trimmed = logoDataUrl.trim();
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'รูปแบบรูปภาพโลโก้ไม่ถูกต้อง (รองรับ PNG, JPG, WebP, GIF, SVG)',
    );
  }
  if (trimmed.length >= SCHOOL_LOGO_MAX_DATA_URL_LENGTH) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ขนาดไฟล์โลโก้ใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาใช้รูปที่เล็กลง',
    );
  }
  return trimmed;
}

/** Validates an optional Electronic Signature Data URL across GAS and in-memory clients. */
export function validateSignatureDataUrl(
  signatureDataUrl: string | null,
): string | null {
  if (signatureDataUrl === null || signatureDataUrl.trim() === '') {
    return null;
  }
  const trimmed = signatureDataUrl.trim();
  if (!/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'รูปแบบไฟล์ลายเซ็นไม่ถูกต้อง (รองรับ PNG, JPG, WebP, GIF, SVG)',
    );
  }
  if (trimmed.length >= SIGNATURE_MAX_DATA_URL_LENGTH) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'ขนาดไฟล์ลายเซ็นใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาใช้รูปที่เล็กลงหรือวาดใหม่',
    );
  }
  return trimmed;
}
