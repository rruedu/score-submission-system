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
