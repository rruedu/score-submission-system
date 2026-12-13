import type {
  AcademicTerm,
  AccountStatus,
  AdminDashboardData,
  AssignmentStudentScope,
  AuditLogEntry,
  AuthenticatedAccount,
  AuthenticatedStudent,
  BulkImportResult,
  BulkStudentRowInput,
  BulkTeacherRowInput,
  ConsolidatedExportData,
  CopyStudentsResult,
  GradingPeriodKey,
  GradingPeriodStatus,
  LoginResult,
  MaxScoresByPeriod,
  RoomAdvisorsRecord,
  RoomOption,
  RoomScoreReportData,
  SchoolProfile,
  SignatureDirectory,
  StudentAccountListData,
  StudentLoginResult,
  StudentRecord,
  StudentScoreViewData,
  StudentStatus,
  TeacherAccountSummary,
  TeacherSignatureEntry,
  TeachingAssignmentDetail,
  TeachingAssignmentRosterData,
  TeachingAssignmentSummary,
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

export interface StudentLoginInput {
  studentCode: string;
  password: string;
}

export interface StudentChangePasswordInput {
  token: string;
  currentPassword?: string;
  newPassword: string;
}

export interface StudentGetScoreViewInput {
  token: string;
  termId?: string;
}

export interface ResetStudentPasswordInput {
  token: string;
  studentCode: string;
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

export interface SetGradingPeriodReleaseInput {
  token: string;
  termId: string;
  periodKey: GradingPeriodKey;
  released: boolean;
}

export interface ListStudentsInput {
  token: string;
  termId: string;
  gradeLevel?: string;
  room?: string;
}

export interface ListRoomStudentsInput {
  token: string;
  termId: string;
  gradeLevel: string;
  room: string;
}

export interface UpsertStudentInput {
  token: string;
  studentId?: string;
  termId: string;
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
  status: StudentStatus;
}

export interface BulkImportStudentsInput {
  token: string;
  termId: string;
  rows: readonly BulkStudentRowInput[];
}

export interface CopyStudentsFromTermInput {
  token: string;
  sourceTermId: string;
  targetTermId: string;
}

export interface RoomTarget {
  gradeLevel: string;
  room: string;
}

export interface CreateTeachingAssignmentInput {
  token: string;
  termId: string;
  gradeLevel: string;
  room: string;
  subjectCode: string;
  subjectName: string;
  maxScores: MaxScoresByPeriod;
  enrolledStudentIds?: readonly string[] | null;
}

export interface CreateTeachingAssignmentsInput {
  token: string;
  termId: string;
  rooms: readonly RoomTarget[];
  subjectCode: string;
  subjectName: string;
  maxScores: MaxScoresByPeriod;
  enrolledStudentIds?: readonly string[] | null;
}

export interface UpdateTeachingAssignmentInput {
  token: string;
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  maxScores: MaxScoresByPeriod;
}

export interface UpdateTeachingAssignmentStudentsInput {
  token: string;
  assignmentId: string;
  studentScope: AssignmentStudentScope;
  enrolledStudentIds?: readonly string[];
}

export interface DeleteTeachingAssignmentInput {
  token: string;
  assignmentId: string;
}

export interface ScoreCellUpdate {
  studentId: string;
  periodKey: GradingPeriodKey;
  value: number | null;
}

export interface SaveScoreBatchInput {
  token: string;
  assignmentId: string;
  updates: readonly ScoreCellUpdate[];
}

export interface SubmitGradingPeriodInput {
  token: string;
  assignmentId: string;
  periodKey: GradingPeriodKey;
}

export interface SetPeriodOverrideUnlockInput {
  token: string;
  assignmentId: string;
  periodKey: GradingPeriodKey;
  unlocked: boolean;
}

export interface GetConsolidatedExportInput {
  token: string;
  termId: string;
  gradeLevel: string;
  room: string;
}

export interface GetRoomScoreReportInput {
  token: string;
  termId: string;
  gradeLevel: string;
  room: string;
}

export interface UpdateRoomAdvisorsInput extends RoomAdvisorsRecord {
  token: string;
  termId: string;
  gradeLevel: string;
  room: string;
}

export interface ListAuditLogsInput {
  token: string;
  limit?: number;
}

export interface UpdateSchoolProfileInput {
  token: string;
  schoolName: string;
  logoDataUrl: string | null;
  directorName?: string;
  directorTitle?: string;
}

export interface UpdateMySignatureInput {
  token: string;
  signatureDataUrl: string | null;
}

export interface UpdateTeacherSignatureInput {
  token: string;
  teacherId: string;
  signatureDataUrl: string | null;
}

export interface UpdateDirectorSignatureInput {
  token: string;
  signatureDataUrl: string | null;
}

export interface ApiClient {
  login(input: LoginInput): Promise<LoginResult>;
  getSession(token: string): Promise<AuthenticatedAccount>;
  logout(token: string): Promise<void>;
  changePassword(input: ChangePasswordInput): Promise<void>;

  studentLogin(input: StudentLoginInput): Promise<StudentLoginResult>;
  studentGetSession(token: string): Promise<AuthenticatedStudent>;
  studentChangePassword(
    input: StudentChangePasswordInput,
  ): Promise<StudentLoginResult>;
  studentGetScoreView(
    input: StudentGetScoreViewInput,
  ): Promise<StudentScoreViewData>;
  listStudentAccounts(token: string): Promise<StudentAccountListData>;
  resetStudentPassword(input: ResetStudentPasswordInput): Promise<void>;

  listTeachers(token: string): Promise<TeacherAccountSummary[]>;
  createTeacher(input: CreateTeacherInput): Promise<TeacherAccountSummary>;
  updateTeacher(input: UpdateTeacherInput): Promise<TeacherAccountSummary>;
  resetTeacherPassword(input: ResetTeacherPasswordInput): Promise<void>;
  bulkImportTeachers(input: BulkImportTeachersInput): Promise<BulkImportResult>;

  listTerms(token: string): Promise<AcademicTerm[]>;
  createTerm(input: CreateTermInput): Promise<AcademicTerm>;
  setActiveTerm(input: SetActiveTermInput): Promise<AcademicTerm>;
  setGradingPeriodStatus(input: SetGradingPeriodStatusInput): Promise<AcademicTerm>;
  setGradingPeriodRelease(
    input: SetGradingPeriodReleaseInput,
  ): Promise<AcademicTerm>;

  listStudents(input: ListStudentsInput): Promise<StudentRecord[]>;
  listRoomStudents(input: ListRoomStudentsInput): Promise<StudentRecord[]>;
  listAvailableRooms(token: string, termId: string): Promise<RoomOption[]>;
  upsertStudent(input: UpsertStudentInput): Promise<StudentRecord>;
  bulkImportStudents(input: BulkImportStudentsInput): Promise<BulkImportResult>;
  copyStudentsFromTerm(
    input: CopyStudentsFromTermInput,
  ): Promise<CopyStudentsResult>;

  listTeachingAssignments(
    token: string,
    termId: string,
  ): Promise<TeachingAssignmentSummary[]>;
  createTeachingAssignment(
    input: CreateTeachingAssignmentInput,
  ): Promise<TeachingAssignmentSummary>;
  createTeachingAssignments(
    input: CreateTeachingAssignmentsInput,
  ): Promise<TeachingAssignmentSummary[]>;
  updateTeachingAssignment(
    input: UpdateTeachingAssignmentInput,
  ): Promise<TeachingAssignmentSummary>;
  getTeachingAssignmentRoster(
    token: string,
    assignmentId: string,
  ): Promise<TeachingAssignmentRosterData>;
  updateTeachingAssignmentStudents(
    input: UpdateTeachingAssignmentStudentsInput,
  ): Promise<TeachingAssignmentSummary>;
  deleteTeachingAssignment(input: DeleteTeachingAssignmentInput): Promise<void>;
  getTeachingAssignmentDetail(
    token: string,
    assignmentId: string,
  ): Promise<TeachingAssignmentDetail>;

  saveScoreBatch(input: SaveScoreBatchInput): Promise<TeachingAssignmentDetail>;
  submitGradingPeriod(
    input: SubmitGradingPeriodInput,
  ): Promise<TeachingAssignmentDetail>;

  getAdminDashboard(token: string, termId: string): Promise<AdminDashboardData>;
  setPeriodOverrideUnlock(
    input: SetPeriodOverrideUnlockInput,
  ): Promise<TeachingAssignmentSummary>;
  getConsolidatedExportData(
    input: GetConsolidatedExportInput,
  ): Promise<ConsolidatedExportData>;
  getRoomScoreReport(
    input: GetRoomScoreReportInput,
  ): Promise<RoomScoreReportData>;
  updateRoomAdvisors(
    input: UpdateRoomAdvisorsInput,
  ): Promise<RoomAdvisorsRecord>;
  listAuditLogs(input: ListAuditLogsInput): Promise<AuditLogEntry[]>;

  getSchoolProfile(): Promise<SchoolProfile>;
  updateSchoolProfile(input: UpdateSchoolProfileInput): Promise<SchoolProfile>;

  getSignatureDirectory(token: string): Promise<SignatureDirectory>;
  updateMySignature(
    input: UpdateMySignatureInput,
  ): Promise<{ signatureDataUrl: string | null }>;
  updateTeacherSignature(
    input: UpdateTeacherSignatureInput,
  ): Promise<TeacherSignatureEntry>;
  updateDirectorSignature(
    input: UpdateDirectorSignatureInput,
  ): Promise<{ directorSignatureDataUrl: string | null }>;
}
