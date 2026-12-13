export type AccountRole = 'admin' | 'teacher';
export type AccountStatus = 'active' | 'disabled';

export const AUTH_LIMITS = {
  SESSION_DURATION_MS: 12 * 60 * 60 * 1000,
  MIN_PASSWORD_LENGTH: 6,
  MAX_FAILED_ATTEMPTS: 5,
  LOCKOUT_DURATION_SECONDS: 15 * 60,
} as const;

export const STUDENT_AUTH_LIMITS = {
  SESSION_DURATION_MS: 2 * 60 * 60 * 1000,
  MIN_PASSWORD_LENGTH: 6,
  MAX_FAILED_ATTEMPTS: 5,
  LOCKOUT_DURATION_SECONDS: 15 * 60,
} as const;

export type StudentSessionScope = 'active' | 'must_change_password';

export interface StudentPortalProfile {
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
}

export interface AuthenticatedStudent extends StudentPortalProfile {
  termId: string;
  termDisplayLabel: string;
  scope: StudentSessionScope;
}

export interface StudentLoginResult {
  token: string;
  expiresAt: string;
  student: AuthenticatedStudent;
}

export interface StudentTermOption {
  termId: string;
  displayLabel: string;
  isActive: boolean;
}

export type StudentPeriodScoreCell =
  | {
      status: 'pending';
      maxScore: number;
    }
  | {
      status: 'submitted';
      value: number | null;
      maxScore: number;
      isBelowHalf: boolean;
    };

export interface StudentPortalAssignmentRow {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  periods: Partial<Record<GradingPeriodKey, StudentPeriodScoreCell>>;
  releasedEarnedTotal: number | null;
  releasedMaxTotal: number;
  hasBelowHalf: boolean;
}

export interface StudentScoreViewData {
  selectedTerm: StudentTermOption;
  availableTerms: StudentTermOption[];
  student: StudentPortalProfile;
  releasedPeriodKeys: GradingPeriodKey[];
  assignments: StudentPortalAssignmentRow[];
}

export type StudentPasswordStatus = 'default' | 'custom';

export interface StudentAccountOverview extends StudentPortalProfile {
  studentId: string;
  passwordStatus: StudentPasswordStatus;
}

export interface StudentAccountListData {
  termId: string | null;
  termDisplayLabel: string;
  items: StudentAccountOverview[];
}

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

export interface CopyStudentsResult {
  copiedCount: number;
  skippedCount: number;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string;
  actorName: string;
  actionType: string;
  targetEntityId: string;
  summaryJson: string;
  createdAt: string;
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
  studentReleased: boolean;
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

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  not_started: 'ยังไม่เริ่ม',
  draft: 'บันทึกร่าง',
  submitted: 'ส่งแล้ว',
};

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

export type AssignmentStudentScope = 'whole_room' | 'selected_students';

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
  studentScope: AssignmentStudentScope;
  enrolledStudentIds: string[] | null;
  roomActiveStudentCount: number;
  activeStudentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeachingAssignmentRosterStudent {
  studentId: string;
  studentCode: string;
  fullName: string;
  seatNumber: number;
  hasAnyScore: boolean;
}

export interface TeachingAssignmentRosterData {
  assignment: TeachingAssignmentSummary;
  roomStudents: TeachingAssignmentRosterStudent[];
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
  enrolledStudentIds: string[] | null;
  scoresByStudentId: Record<string, Partial<ScoreValuesByPeriod>>;
}

export interface RoomAdvisorsRecord {
  advisor1TeacherId: string;
  advisor1Name: string;
  advisor2TeacherId: string;
  advisor2Name: string;
}

export const EMPTY_ROOM_ADVISORS: RoomAdvisorsRecord = {
  advisor1TeacherId: '',
  advisor1Name: '',
  advisor2TeacherId: '',
  advisor2Name: '',
};

/** Normalizes a Teaching Assignment subject code for case-insensitive duplicate checks. */
export function normalizeSubjectCode(code: string): string {
  return code.trim().toLowerCase();
}

export interface RoomScoreReportData {
  term: AcademicTerm;
  gradeLevel: string;
  room: string;
  visiblePeriodKeys: GradingPeriodKey[];
  students: RoomScoreReportStudent[];
  assignments: RoomScoreReportAssignment[];
  advisors: RoomAdvisorsRecord;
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
  | 'RATE_LIMITED'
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

const ALLOWED_IMAGE_DATA_URL_PATTERN =
  /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i;

function validateImageDataUrl(
  rawDataUrl: string | null,
  options: {
    maxLength: number;
    invalidFormatMessage: string;
    tooLargeMessage: string;
  },
): string | null {
  if (rawDataUrl === null || rawDataUrl.trim() === '') {
    return null;
  }
  const trimmed = rawDataUrl.trim();
  if (!ALLOWED_IMAGE_DATA_URL_PATTERN.test(trimmed)) {
    throw new ApiError('VALIDATION_ERROR', options.invalidFormatMessage);
  }
  if (trimmed.length >= options.maxLength) {
    throw new ApiError('VALIDATION_ERROR', options.tooLargeMessage);
  }
  return trimmed;
}

/** Validates an optional school logo Data URL across GAS and in-memory clients. */
export function validateSchoolLogoDataUrl(
  logoDataUrl: string | null,
): string | null {
  return validateImageDataUrl(logoDataUrl, {
    maxLength: SCHOOL_LOGO_MAX_DATA_URL_LENGTH,
    invalidFormatMessage:
      'รูปแบบรูปภาพโลโก้ไม่ถูกต้อง (รองรับ PNG, JPG, WebP, GIF, SVG)',
    tooLargeMessage:
      'ขนาดไฟล์โลโก้ใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาใช้รูปที่เล็กลง',
  });
}

/** Validates an optional Electronic Signature Data URL across GAS and in-memory clients. */
export function validateSignatureDataUrl(
  signatureDataUrl: string | null,
): string | null {
  return validateImageDataUrl(signatureDataUrl, {
    maxLength: SIGNATURE_MAX_DATA_URL_LENGTH,
    invalidFormatMessage:
      'รูปแบบไฟล์ลายเซ็นไม่ถูกต้อง (รองรับ PNG, JPG, WebP, GIF, SVG)',
    tooLargeMessage:
      'ขนาดไฟล์ลายเซ็นใหญ่เกินกว่าที่ Google Sheets รองรับ กรุณาใช้รูปที่เล็กลงหรือวาดใหม่',
  });
}
