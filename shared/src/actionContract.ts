import type {
  ApiClient,
  BulkImportStudentsInput,
  BulkImportTeachersInput,
  ChangePasswordInput,
  CopyStudentsFromTermInput,
  CreateTeacherInput,
  CreateTeachingAssignmentInput,
  CreateTeachingAssignmentsInput,
  CreateTermInput,
  DeleteTeachingAssignmentInput,
  GetConsolidatedExportInput,
  GetRoomScoreReportInput,
  ListAuditLogsInput,
  ListRoomStudentsInput,
  ListStudentsInput,
  LoginInput,
  ResetStudentPasswordInput,
  ResetTeacherPasswordInput,
  RoomTarget,
  SaveScoreBatchInput,
  ScoreCellUpdate,
  SetActiveTermInput,
  SetGradingPeriodReleaseInput,
  SetGradingPeriodStatusInput,
  SetPeriodOverrideUnlockInput,
  StudentChangePasswordInput,
  StudentGetScoreViewInput,
  StudentLoginInput,
  SubmitGradingPeriodInput,
  UpdateDirectorSignatureInput,
  UpdateMySignatureInput,
  UpdateRoomAdvisorsInput,
  UpdateSchoolProfileInput,
  UpdateTeacherInput,
  UpdateTeacherSignatureInput,
  UpdateTeachingAssignmentInput,
  UpdateTeachingAssignmentStudentsInput,
  UpsertStudentInput,
} from './apiClient.js';
import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountStatus,
  type AdminDashboardData,
  type AssignmentStudentScope,
  type AuditLogEntry,
  type AuthenticatedAccount,
  type AuthenticatedStudent,
  type BulkImportResult,
  type BulkStudentRowInput,
  type BulkTeacherRowInput,
  type ConsolidatedExportData,
  type CopyStudentsResult,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type LoginResult,
  type MaxScoresByPeriod,
  type RoomAdvisorsRecord,
  type RoomOption,
  type RoomScoreReportData,
  type SchoolProfile,
  type SignatureDirectory,
  type StudentAccountListData,
  type StudentLoginResult,
  type StudentRecord,
  type StudentScoreViewData,
  type StudentStatus,
  type TeacherAccountSummary,
  type TeacherSignatureEntry,
  type TeachingAssignmentDetail,
  type TeachingAssignmentRosterData,
  type TeachingAssignmentSummary,
} from './types.js';

export interface TokenPayload {
  token: string;
}

export interface TokenTermPayload {
  token: string;
  termId: string;
}

export interface TokenAssignmentPayload {
  token: string;
  assignmentId: string;
}

export type EmptyPayload = Record<string, never>;

export interface ActionContractMap {
  login: { payload: LoginInput; result: LoginResult };
  getSession: { payload: TokenPayload; result: AuthenticatedAccount };
  logout: { payload: TokenPayload; result: null };
  changePassword: { payload: ChangePasswordInput; result: null };

  studentLogin: { payload: StudentLoginInput; result: StudentLoginResult };
  studentGetSession: { payload: TokenPayload; result: AuthenticatedStudent };
  studentChangePassword: {
    payload: StudentChangePasswordInput;
    result: StudentLoginResult;
  };
  studentGetScoreView: {
    payload: StudentGetScoreViewInput;
    result: StudentScoreViewData;
  };
  listStudentAccounts: {
    payload: TokenPayload;
    result: StudentAccountListData;
  };
  resetStudentPassword: {
    payload: ResetStudentPasswordInput;
    result: null;
  };

  listTeachers: { payload: TokenPayload; result: TeacherAccountSummary[] };
  createTeacher: { payload: CreateTeacherInput; result: TeacherAccountSummary };
  updateTeacher: { payload: UpdateTeacherInput; result: TeacherAccountSummary };
  resetTeacherPassword: { payload: ResetTeacherPasswordInput; result: null };
  bulkImportTeachers: { payload: BulkImportTeachersInput; result: BulkImportResult };

  listTerms: { payload: TokenPayload; result: AcademicTerm[] };
  createTerm: { payload: CreateTermInput; result: AcademicTerm };
  setActiveTerm: { payload: SetActiveTermInput; result: AcademicTerm };
  setGradingPeriodStatus: { payload: SetGradingPeriodStatusInput; result: AcademicTerm };
  setGradingPeriodRelease: {
    payload: SetGradingPeriodReleaseInput;
    result: AcademicTerm;
  };

  listStudents: { payload: ListStudentsInput; result: StudentRecord[] };
  listRoomStudents: { payload: ListRoomStudentsInput; result: StudentRecord[] };
  listAvailableRooms: { payload: TokenTermPayload; result: RoomOption[] };
  upsertStudent: { payload: UpsertStudentInput; result: StudentRecord };
  bulkImportStudents: { payload: BulkImportStudentsInput; result: BulkImportResult };
  copyStudentsFromTerm: {
    payload: CopyStudentsFromTermInput;
    result: CopyStudentsResult;
  };

  listTeachingAssignments: {
    payload: TokenTermPayload;
    result: TeachingAssignmentSummary[];
  };
  createTeachingAssignment: {
    payload: CreateTeachingAssignmentInput;
    result: TeachingAssignmentSummary;
  };
  createTeachingAssignments: {
    payload: CreateTeachingAssignmentsInput;
    result: TeachingAssignmentSummary[];
  };
  updateTeachingAssignment: {
    payload: UpdateTeachingAssignmentInput;
    result: TeachingAssignmentSummary;
  };
  getTeachingAssignmentRoster: {
    payload: TokenAssignmentPayload;
    result: TeachingAssignmentRosterData;
  };
  updateTeachingAssignmentStudents: {
    payload: UpdateTeachingAssignmentStudentsInput;
    result: TeachingAssignmentSummary;
  };
  deleteTeachingAssignment: {
    payload: DeleteTeachingAssignmentInput;
    result: null;
  };
  getTeachingAssignmentDetail: {
    payload: TokenAssignmentPayload;
    result: TeachingAssignmentDetail;
  };
  saveScoreBatch: {
    payload: SaveScoreBatchInput;
    result: TeachingAssignmentDetail;
  };
  submitGradingPeriod: {
    payload: SubmitGradingPeriodInput;
    result: TeachingAssignmentDetail;
  };

  getAdminDashboard: { payload: TokenTermPayload; result: AdminDashboardData };
  setPeriodOverrideUnlock: {
    payload: SetPeriodOverrideUnlockInput;
    result: TeachingAssignmentSummary;
  };
  getConsolidatedExportData: {
    payload: GetConsolidatedExportInput;
    result: ConsolidatedExportData;
  };
  getRoomScoreReport: {
    payload: GetRoomScoreReportInput;
    result: RoomScoreReportData;
  };
  updateRoomAdvisors: {
    payload: UpdateRoomAdvisorsInput;
    result: RoomAdvisorsRecord;
  };
  listAuditLogs: {
    payload: ListAuditLogsInput;
    result: AuditLogEntry[];
  };

  getSchoolProfile: { payload: EmptyPayload; result: SchoolProfile };
  updateSchoolProfile: { payload: UpdateSchoolProfileInput; result: SchoolProfile };

  getSignatureDirectory: { payload: TokenPayload; result: SignatureDirectory };
  updateMySignature: {
    payload: UpdateMySignatureInput;
    result: { signatureDataUrl: string | null };
  };
  updateTeacherSignature: {
    payload: UpdateTeacherSignatureInput;
    result: TeacherSignatureEntry;
  };
  updateDirectorSignature: {
    payload: UpdateDirectorSignatureInput;
    result: { directorSignatureDataUrl: string | null };
  };
}

export type ActionName = keyof ActionContractMap;
export type ActionPayload<K extends ActionName> = ActionContractMap[K]['payload'];
export type ActionResult<K extends ActionName> = ActionContractMap[K]['result'];

export interface ActionTransport {
  invoke<K extends ActionName>(
    action: K,
    payload: ActionPayload<K>,
  ): Promise<ActionResult<K>>;
}

const ACCOUNT_STATUSES: readonly AccountStatus[] = ['active', 'disabled'];
const STUDENT_STATUSES: readonly StudentStatus[] = ['active', 'withdrawn'];
const ASSIGNMENT_STUDENT_SCOPES: readonly AssignmentStudentScope[] = [
  'whole_room',
  'selected_students',
];
const GRADING_PERIOD_STATUSES: readonly GradingPeriodStatus[] = [
  'hidden',
  'open',
  'locked',
];

function validationError(field: string): never {
  throw new ApiError('VALIDATION_ERROR', `Missing or invalid field: ${field}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  if (typeof value !== 'string') {
    validationError(key);
  }
  return value;
}

function optionalString(
  payload: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = payload[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    validationError(key);
  }
  return value;
}

function nullableString(
  payload: Record<string, unknown>,
  key: string,
): string | null {
  const value = payload[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    validationError(key);
  }
  return value;
}

function requireNumber(payload: Record<string, unknown>, key: string): number {
  const value = payload[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    validationError(key);
  }
  return value;
}

function optionalNumber(
  payload: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = payload[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    validationError(key);
  }
  return value;
}

function requireBoolean(payload: Record<string, unknown>, key: string): boolean {
  const value = payload[key];
  if (typeof value !== 'boolean') {
    validationError(key);
  }
  return value;
}

function optionalBoolean(
  payload: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const value = payload[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    validationError(key);
  }
  return value;
}

function optionalStringArray(
  payload: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const value = payload[key];
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    validationError(key);
  }
  return value as string[];
}

function optionalNullableStringArray(
  payload: Record<string, unknown>,
  key: string,
): string[] | null | undefined {
  const value = payload[key];
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    validationError(key);
  }
  return value as string[];
}

function requireEnum<T extends string>(
  payload: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T {
  const value = payload[key];
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    validationError(key);
  }
  return value as T;
}

function requireMaxScores(
  payload: Record<string, unknown>,
  key: string,
): MaxScoresByPeriod {
  const raw = payload[key];
  if (!isPlainObject(raw)) {
    validationError(key);
  }
  const result = {} as MaxScoresByPeriod;
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const num = raw[periodKey];
    if (typeof num !== 'number' || !Number.isFinite(num)) {
      validationError(`${key}.${periodKey}`);
    }
    result[periodKey] = num;
  }
  return result;
}

function requireRoomTargets(
  payload: Record<string, unknown>,
  key: string,
): RoomTarget[] {
  const raw = payload[key];
  if (!Array.isArray(raw)) {
    validationError(key);
  }
  return raw.map((item, idx) => {
    if (!isPlainObject(item)) {
      validationError(`${key}[${idx}]`);
    }
    const gradeLevel = item.gradeLevel;
    const room = item.room;
    if (typeof gradeLevel !== 'string' || typeof room !== 'string') {
      validationError(`${key}[${idx}]`);
    }
    return { gradeLevel, room };
  });
}

function requireScoreUpdates(
  payload: Record<string, unknown>,
  key: string,
): ScoreCellUpdate[] {
  const raw = payload[key];
  if (!Array.isArray(raw)) {
    validationError(key);
  }
  return raw.map((item, idx) => {
    if (!isPlainObject(item)) {
      validationError(`${key}[${idx}]`);
    }
    const studentId = item.studentId;
    const periodKey = item.periodKey;
    const value = item.value;
    if (
      typeof studentId !== 'string' ||
      typeof periodKey !== 'string' ||
      !GRADING_PERIOD_ORDER.includes(periodKey as GradingPeriodKey) ||
      !(value === null || (typeof value === 'number' && Number.isFinite(value)))
    ) {
      validationError(`${key}[${idx}]`);
    }
    return {
      studentId,
      periodKey: periodKey as GradingPeriodKey,
      value,
    };
  });
}

function requireBulkTeacherRows(
  payload: Record<string, unknown>,
  key: string,
): BulkTeacherRowInput[] {
  const raw = payload[key];
  if (!Array.isArray(raw)) {
    validationError(key);
  }
  return raw.map((item, idx) => {
    if (!isPlainObject(item)) {
      validationError(`${key}[${idx}]`);
    }
    const username = item.username;
    const fullName = item.fullName;
    const password = item.password;
    const status = item.status;
    if (
      typeof username !== 'string' ||
      typeof fullName !== 'string' ||
      typeof password !== 'string' ||
      (status !== undefined &&
        (typeof status !== 'string' ||
          !ACCOUNT_STATUSES.includes(status as AccountStatus)))
    ) {
      validationError(`${key}[${idx}]`);
    }
    return {
      username,
      fullName,
      password,
      status: status as AccountStatus | undefined,
    };
  });
}

function requireBulkStudentRows(
  payload: Record<string, unknown>,
  key: string,
): BulkStudentRowInput[] {
  const raw = payload[key];
  if (!Array.isArray(raw)) {
    validationError(key);
  }
  return raw.map((item, idx) => {
    if (!isPlainObject(item)) {
      validationError(`${key}[${idx}]`);
    }
    const studentCode = item.studentCode;
    const fullName = item.fullName;
    const gradeLevel = item.gradeLevel;
    const room = item.room;
    const seatNumber = item.seatNumber;
    const status = item.status;
    if (
      typeof studentCode !== 'string' ||
      typeof fullName !== 'string' ||
      typeof gradeLevel !== 'string' ||
      typeof room !== 'string' ||
      typeof seatNumber !== 'number' ||
      !Number.isFinite(seatNumber) ||
      (status !== undefined &&
        (typeof status !== 'string' ||
          !STUDENT_STATUSES.includes(status as StudentStatus)))
    ) {
      validationError(`${key}[${idx}]`);
    }
    return {
      studentCode,
      fullName,
      gradeLevel,
      room,
      seatNumber,
      status: status as StudentStatus | undefined,
    };
  });
}

const decodeToken = (payload: Record<string, unknown>): TokenPayload => ({
  token: requireString(payload, 'token'),
});

const decodeTokenTerm = (payload: Record<string, unknown>): TokenTermPayload => ({
  token: requireString(payload, 'token'),
  termId: requireString(payload, 'termId'),
});

const decodeRoomScope = (
  payload: Record<string, unknown>,
): GetRoomScoreReportInput => ({
  token: requireString(payload, 'token'),
  termId: requireString(payload, 'termId'),
  gradeLevel: requireString(payload, 'gradeLevel'),
  room: requireString(payload, 'room'),
});

const decodeRoomAdvisors = (
  payload: Record<string, unknown>,
): RoomAdvisorsRecord => ({
  advisor1TeacherId: requireString(payload, 'advisor1TeacherId'),
  advisor1Name: requireString(payload, 'advisor1Name'),
  advisor2TeacherId: requireString(payload, 'advisor2TeacherId'),
  advisor2Name: requireString(payload, 'advisor2Name'),
});

export type ActionDecoderMap = {
  [K in ActionName]: (payload: Record<string, unknown>) => ActionPayload<K>;
};

export const ACTION_DECODERS: ActionDecoderMap = {
  login: (p) => ({
    username: requireString(p, 'username'),
    password: requireString(p, 'password'),
  }),
  getSession: decodeToken,
  logout: decodeToken,
  changePassword: (p) => ({
    token: requireString(p, 'token'),
    currentPassword: requireString(p, 'currentPassword'),
    newPassword: requireString(p, 'newPassword'),
  }),

  studentLogin: (p) => ({
    studentCode: requireString(p, 'studentCode'),
    password: requireString(p, 'password'),
  }),
  studentGetSession: decodeToken,
  studentChangePassword: (p) => ({
    token: requireString(p, 'token'),
    currentPassword: optionalString(p, 'currentPassword'),
    newPassword: requireString(p, 'newPassword'),
  }),
  studentGetScoreView: (p) => ({
    token: requireString(p, 'token'),
    termId: optionalString(p, 'termId'),
  }),
  listStudentAccounts: decodeToken,
  resetStudentPassword: (p) => ({
    token: requireString(p, 'token'),
    studentCode: requireString(p, 'studentCode'),
  }),

  listTeachers: decodeToken,
  createTeacher: (p) => ({
    token: requireString(p, 'token'),
    username: requireString(p, 'username'),
    fullName: requireString(p, 'fullName'),
    initialPassword: requireString(p, 'initialPassword'),
  }),
  updateTeacher: (p) => ({
    token: requireString(p, 'token'),
    teacherId: requireString(p, 'teacherId'),
    fullName: requireString(p, 'fullName'),
    status: requireEnum(p, 'status', ACCOUNT_STATUSES),
  }),
  resetTeacherPassword: (p) => ({
    token: requireString(p, 'token'),
    teacherId: requireString(p, 'teacherId'),
    newPassword: requireString(p, 'newPassword'),
  }),
  bulkImportTeachers: (p) => ({
    token: requireString(p, 'token'),
    rows: requireBulkTeacherRows(p, 'rows'),
  }),

  listTerms: decodeToken,
  createTerm: (p) => ({
    token: requireString(p, 'token'),
    academicYear: requireString(p, 'academicYear'),
    termNumber: requireString(p, 'termNumber'),
    displayLabel: requireString(p, 'displayLabel'),
    activate: optionalBoolean(p, 'activate'),
  }),
  setActiveTerm: decodeTokenTerm,
  setGradingPeriodStatus: (p) => ({
    token: requireString(p, 'token'),
    termId: requireString(p, 'termId'),
    periodKey: requireEnum(p, 'periodKey', GRADING_PERIOD_ORDER),
    status: requireEnum(p, 'status', GRADING_PERIOD_STATUSES),
  }),
  setGradingPeriodRelease: (p) => ({
    token: requireString(p, 'token'),
    termId: requireString(p, 'termId'),
    periodKey: requireEnum(p, 'periodKey', GRADING_PERIOD_ORDER),
    released: requireBoolean(p, 'released'),
  }),

  listStudents: (p) => ({
    token: requireString(p, 'token'),
    termId: requireString(p, 'termId'),
    gradeLevel: optionalString(p, 'gradeLevel'),
    room: optionalString(p, 'room'),
  }),
  listRoomStudents: decodeRoomScope,
  listAvailableRooms: decodeTokenTerm,
  upsertStudent: (p) => ({
    token: requireString(p, 'token'),
    studentId: optionalString(p, 'studentId'),
    termId: requireString(p, 'termId'),
    studentCode: requireString(p, 'studentCode'),
    fullName: requireString(p, 'fullName'),
    gradeLevel: requireString(p, 'gradeLevel'),
    room: requireString(p, 'room'),
    seatNumber: requireNumber(p, 'seatNumber'),
    status: requireEnum(p, 'status', STUDENT_STATUSES),
  }),
  bulkImportStudents: (p) => ({
    token: requireString(p, 'token'),
    termId: requireString(p, 'termId'),
    rows: requireBulkStudentRows(p, 'rows'),
  }),
  copyStudentsFromTerm: (p) => ({
    token: requireString(p, 'token'),
    sourceTermId: requireString(p, 'sourceTermId'),
    targetTermId: requireString(p, 'targetTermId'),
  }),

  listTeachingAssignments: decodeTokenTerm,
  createTeachingAssignment: (p) => ({
    token: requireString(p, 'token'),
    termId: requireString(p, 'termId'),
    gradeLevel: requireString(p, 'gradeLevel'),
    room: requireString(p, 'room'),
    subjectCode: requireString(p, 'subjectCode'),
    subjectName: requireString(p, 'subjectName'),
    maxScores: requireMaxScores(p, 'maxScores'),
    enrolledStudentIds: optionalNullableStringArray(p, 'enrolledStudentIds'),
  }),
  createTeachingAssignments: (p) => ({
    token: requireString(p, 'token'),
    termId: requireString(p, 'termId'),
    rooms: requireRoomTargets(p, 'rooms'),
    subjectCode: requireString(p, 'subjectCode'),
    subjectName: requireString(p, 'subjectName'),
    maxScores: requireMaxScores(p, 'maxScores'),
    enrolledStudentIds: optionalNullableStringArray(p, 'enrolledStudentIds'),
  }),
  updateTeachingAssignment: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
    subjectCode: requireString(p, 'subjectCode'),
    subjectName: requireString(p, 'subjectName'),
    maxScores: requireMaxScores(p, 'maxScores'),
  }),
  getTeachingAssignmentRoster: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
  }),
  updateTeachingAssignmentStudents: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
    studentScope: requireEnum(p, 'studentScope', ASSIGNMENT_STUDENT_SCOPES),
    enrolledStudentIds: optionalStringArray(p, 'enrolledStudentIds'),
  }),
  deleteTeachingAssignment: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
  }),
  getTeachingAssignmentDetail: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
  }),
  saveScoreBatch: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
    updates: requireScoreUpdates(p, 'updates'),
  }),
  submitGradingPeriod: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
    periodKey: requireEnum(p, 'periodKey', GRADING_PERIOD_ORDER),
  }),

  getAdminDashboard: decodeTokenTerm,
  setPeriodOverrideUnlock: (p) => ({
    token: requireString(p, 'token'),
    assignmentId: requireString(p, 'assignmentId'),
    periodKey: requireEnum(p, 'periodKey', GRADING_PERIOD_ORDER),
    unlocked: requireBoolean(p, 'unlocked'),
  }),
  getConsolidatedExportData: decodeRoomScope,
  getRoomScoreReport: decodeRoomScope,
  updateRoomAdvisors: (p) => ({
    ...decodeRoomScope(p),
    ...decodeRoomAdvisors(p),
  }),
  listAuditLogs: (p) => ({
    token: requireString(p, 'token'),
    limit: optionalNumber(p, 'limit'),
  }),

  getSchoolProfile: () => ({}),
  updateSchoolProfile: (p) => ({
    token: requireString(p, 'token'),
    schoolName: requireString(p, 'schoolName'),
    logoDataUrl: nullableString(p, 'logoDataUrl'),
    directorName: optionalString(p, 'directorName'),
    directorTitle: optionalString(p, 'directorTitle'),
  }),

  getSignatureDirectory: decodeToken,
  updateMySignature: (p) => ({
    token: requireString(p, 'token'),
    signatureDataUrl: nullableString(p, 'signatureDataUrl'),
  }),
  updateTeacherSignature: (p) => ({
    token: requireString(p, 'token'),
    teacherId: requireString(p, 'teacherId'),
    signatureDataUrl: nullableString(p, 'signatureDataUrl'),
  }),
  updateDirectorSignature: (p) => ({
    token: requireString(p, 'token'),
    signatureDataUrl: nullableString(p, 'signatureDataUrl'),
  }),
};

export const ACTION_NAMES = Object.keys(ACTION_DECODERS) as ActionName[];

const ACTION_NAME_SET = new Set<string>(ACTION_NAMES);

export function isActionName(value: string): value is ActionName {
  return ACTION_NAME_SET.has(value);
}

export function decodeActionPayload<K extends ActionName>(
  action: K,
  payload: Record<string, unknown>,
): ActionPayload<K> {
  return ACTION_DECODERS[action](payload);
}

export function createApiClient(transport: ActionTransport): ApiClient {
  return {
    login: (input) => transport.invoke('login', input),
    getSession: (token) => transport.invoke('getSession', { token }),
    logout: async (token) => {
      await transport.invoke('logout', { token });
    },
    changePassword: async (input) => {
      await transport.invoke('changePassword', input);
    },

    studentLogin: (input) => transport.invoke('studentLogin', input),
    studentGetSession: (token) =>
      transport.invoke('studentGetSession', { token }),
    studentChangePassword: (input) =>
      transport.invoke('studentChangePassword', input),
    studentGetScoreView: (input) =>
      transport.invoke('studentGetScoreView', input),
    listStudentAccounts: (token) =>
      transport.invoke('listStudentAccounts', { token }),
    resetStudentPassword: async (input) => {
      await transport.invoke('resetStudentPassword', input);
    },

    listTeachers: (token) => transport.invoke('listTeachers', { token }),
    createTeacher: (input) => transport.invoke('createTeacher', input),
    updateTeacher: (input) => transport.invoke('updateTeacher', input),
    resetTeacherPassword: async (input) => {
      await transport.invoke('resetTeacherPassword', input);
    },
    bulkImportTeachers: (input) => transport.invoke('bulkImportTeachers', input),

    listTerms: (token) => transport.invoke('listTerms', { token }),
    createTerm: (input) => transport.invoke('createTerm', input),
    setActiveTerm: (input) => transport.invoke('setActiveTerm', input),
    setGradingPeriodStatus: (input) =>
      transport.invoke('setGradingPeriodStatus', input),
    setGradingPeriodRelease: (input) =>
      transport.invoke('setGradingPeriodRelease', input),

    listStudents: (input) => transport.invoke('listStudents', input),
    listRoomStudents: (input) => transport.invoke('listRoomStudents', input),
    listAvailableRooms: (token, termId) =>
      transport.invoke('listAvailableRooms', { token, termId }),
    upsertStudent: (input) => transport.invoke('upsertStudent', input),
    bulkImportStudents: (input) => transport.invoke('bulkImportStudents', input),
    copyStudentsFromTerm: (input) =>
      transport.invoke('copyStudentsFromTerm', input),

    listTeachingAssignments: (token, termId) =>
      transport.invoke('listTeachingAssignments', { token, termId }),
    createTeachingAssignment: (input) =>
      transport.invoke('createTeachingAssignment', input),
    createTeachingAssignments: (input) =>
      transport.invoke('createTeachingAssignments', input),
    updateTeachingAssignment: (input) =>
      transport.invoke('updateTeachingAssignment', input),
    getTeachingAssignmentRoster: (token, assignmentId) =>
      transport.invoke('getTeachingAssignmentRoster', { token, assignmentId }),
    updateTeachingAssignmentStudents: (input) =>
      transport.invoke('updateTeachingAssignmentStudents', input),
    deleteTeachingAssignment: async (input) => {
      await transport.invoke('deleteTeachingAssignment', input);
    },
    getTeachingAssignmentDetail: (token, assignmentId) =>
      transport.invoke('getTeachingAssignmentDetail', { token, assignmentId }),
    saveScoreBatch: (input) => transport.invoke('saveScoreBatch', input),
    submitGradingPeriod: (input) => transport.invoke('submitGradingPeriod', input),

    getAdminDashboard: (token, termId) =>
      transport.invoke('getAdminDashboard', { token, termId }),
    setPeriodOverrideUnlock: (input) =>
      transport.invoke('setPeriodOverrideUnlock', input),
    getConsolidatedExportData: (input) =>
      transport.invoke('getConsolidatedExportData', input),
    getRoomScoreReport: (input) => transport.invoke('getRoomScoreReport', input),
    updateRoomAdvisors: (input) => transport.invoke('updateRoomAdvisors', input),
    listAuditLogs: (input) => transport.invoke('listAuditLogs', input),

    getSchoolProfile: () => transport.invoke('getSchoolProfile', {}),
    updateSchoolProfile: (input) => transport.invoke('updateSchoolProfile', input),

    getSignatureDirectory: (token) =>
      transport.invoke('getSignatureDirectory', { token }),
    updateMySignature: (input) => transport.invoke('updateMySignature', input),
    updateTeacherSignature: (input) =>
      transport.invoke('updateTeacherSignature', input),
    updateDirectorSignature: (input) =>
      transport.invoke('updateDirectorSignature', input),
  };
}
