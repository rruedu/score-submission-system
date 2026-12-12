import type {
  AccountStatus,
  AuthenticatedAccount,
  BulkImportResult,
  BulkTeacherRowInput,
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
}
