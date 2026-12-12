import type {
  AcademicTerm,
  AccountStatus,
  AuthenticatedAccount,
  BulkImportResult,
  BulkTeacherRowInput,
  GradingPeriodKey,
  GradingPeriodStatus,
  LoginResult,
  TeacherAccountSummary,
} from './types.js';

export interface LoginInput {
  username: string;
  password: string;
}

export interface ChangePasswordInput {
  token: string;
  currentPassword: string;
  newPassword: string;
}

export interface CreateTeacherInput {
  token: string;
  username: string;
  fullName: string;
  initialPassword: string;
}

export interface UpdateTeacherInput {
  token: string;
  teacherId: string;
  fullName: string;
  status: AccountStatus;
}

export interface ResetTeacherPasswordInput {
  token: string;
  teacherId: string;
  newPassword: string;
}

export interface BulkImportTeachersInput {
  token: string;
  rows: readonly BulkTeacherRowInput[];
}

export interface CreateTermInput {
  token: string;
  academicYear: string;
  termNumber: string;
  displayLabel: string;
  activate?: boolean;
}

export interface SetActiveTermInput {
  token: string;
  termId: string;
}

export interface SetGradingPeriodStatusInput {
  token: string;
  termId: string;
  periodKey: GradingPeriodKey;
  status: GradingPeriodStatus;
}

export interface ApiClient {
  login(input: LoginInput): Promise<LoginResult>;
  getSession(token: string): Promise<AuthenticatedAccount>;
  logout(token: string): Promise<void>;
  changePassword(input: ChangePasswordInput): Promise<void>;

  listTeachers(token: string): Promise<TeacherAccountSummary[]>;
  createTeacher(input: CreateTeacherInput): Promise<TeacherAccountSummary>;
  updateTeacher(input: UpdateTeacherInput): Promise<TeacherAccountSummary>;
  resetTeacherPassword(input: ResetTeacherPasswordInput): Promise<void>;
  bulkImportTeachers(input: BulkImportTeachersInput): Promise<BulkImportResult>;

  listTerms(token: string): Promise<AcademicTerm[]>;
  createTerm(input: CreateTermInput): Promise<AcademicTerm>;
  setActiveTerm(input: SetActiveTermInput): Promise<AcademicTerm>;
  setGradingPeriodStatus(input: SetGradingPeriodStatusInput): Promise<AcademicTerm>;
}
