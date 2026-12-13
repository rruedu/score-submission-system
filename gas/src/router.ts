import {
  ApiError,
  decodeActionPayload,
  isActionName,
  type ActionName,
  type ActionPayload,
  type ActionResult,
  type ApiResponse,
} from '@shared/index.js';
import type { Backend } from './backend.js';

export interface ActionEnvelope {
  action: string;
  payload?: Record<string, unknown>;
}

type ActionHandlerMap = {
  [K in ActionName]: (
    backend: Backend,
    payload: ActionPayload<K>,
  ) => ActionResult<K>;
};

const ACTION_HANDLERS: ActionHandlerMap = {
  login: (b, p) => b.login(p),
  getSession: (b, p) => b.getSession(p.token),
  logout: (b, p) => {
    b.logout(p.token);
    return null;
  },
  changePassword: (b, p) => {
    b.changePassword(p);
    return null;
  },

  studentLogin: (b, p) => b.studentLogin(p),
  studentGetSession: (b, p) => b.studentGetSession(p.token),
  studentChangePassword: (b, p) => b.studentChangePassword(p),
  studentGetScoreView: (b, p) => b.studentGetScoreView(p),
  listStudentAccounts: (b, p) => b.listStudentAccounts(p.token),
  resetStudentPassword: (b, p) => {
    b.resetStudentPassword(p);
    return null;
  },

  listTeachers: (b, p) => b.listTeachers(p.token),
  createTeacher: (b, p) => b.createTeacher(p),
  updateTeacher: (b, p) => b.updateTeacher(p),
  resetTeacherPassword: (b, p) => {
    b.resetTeacherPassword(p);
    return null;
  },
  bulkImportTeachers: (b, p) => b.bulkImportTeachers(p),

  listTerms: (b, p) => b.listTerms(p.token),
  createTerm: (b, p) => b.createTerm(p),
  setActiveTerm: (b, p) => b.setActiveTerm(p),
  setGradingPeriodStatus: (b, p) => b.setGradingPeriodStatus(p),
  setGradingPeriodRelease: (b, p) => b.setGradingPeriodRelease(p),

  listStudents: (b, p) => b.listStudents(p),
  listRoomStudents: (b, p) => b.listRoomStudents(p),
  listAvailableRooms: (b, p) => b.listAvailableRooms(p.token, p.termId),
  upsertStudent: (b, p) => b.upsertStudent(p),
  bulkImportStudents: (b, p) => b.bulkImportStudents(p),
  copyStudentsFromTerm: (b, p) => b.copyStudentsFromTerm(p),

  listTeachingAssignments: (b, p) => b.listTeachingAssignments(p.token, p.termId),
  createTeachingAssignment: (b, p) => b.createTeachingAssignment(p),
  createTeachingAssignments: (b, p) => b.createTeachingAssignments(p),
  updateTeachingAssignment: (b, p) => b.updateTeachingAssignment(p),
  getTeachingAssignmentRoster: (b, p) =>
    b.getTeachingAssignmentRoster(p.token, p.assignmentId),
  updateTeachingAssignmentStudents: (b, p) =>
    b.updateTeachingAssignmentStudents(p),
  deleteTeachingAssignment: (b, p) => {
    b.deleteTeachingAssignment(p);
    return null;
  },
  getTeachingAssignmentDetail: (b, p) =>
    b.getTeachingAssignmentDetail(p.token, p.assignmentId),
  saveScoreBatch: (b, p) => b.saveScoreBatch(p),
  submitGradingPeriod: (b, p) => b.submitGradingPeriod(p),

  getAdminDashboard: (b, p) => b.getAdminDashboard(p.token, p.termId),
  setPeriodOverrideUnlock: (b, p) => b.setPeriodOverrideUnlock(p),
  getConsolidatedExportData: (b, p) => b.getConsolidatedExportData(p),
  getRoomScoreReport: (b, p) => b.getRoomScoreReport(p),
  updateRoomAdvisors: (b, p) => b.updateRoomAdvisors(p),
  listAuditLogs: (b, p) => b.listAuditLogs(p),

  getSchoolProfile: (b) => b.getSchoolProfile(),
  updateSchoolProfile: (b, p) => b.updateSchoolProfile(p),

  getSignatureDirectory: (b, p) => b.getSignatureDirectory(p.token),
  updateMySignature: (b, p) => b.updateMySignature(p),
  updateTeacherSignature: (b, p) => b.updateTeacherSignature(p),
  updateDirectorSignature: (b, p) => b.updateDirectorSignature(p),
};

function dispatchAction<K extends ActionName>(
  backend: Backend,
  action: K,
  rawPayload: Record<string, unknown>,
): ActionResult<K> {
  const decoded = decodeActionPayload(action, rawPayload);
  return ACTION_HANDLERS[action](backend, decoded);
}

export function handleAction(
  backend: Backend,
  envelope: ActionEnvelope,
): ApiResponse<unknown> {
  try {
    if (!envelope || typeof envelope.action !== 'string' || !isActionName(envelope.action)) {
      throw new ApiError('NOT_FOUND', `Unknown action: ${envelope?.action ?? ''}`);
    }

    const rawPayload =
      envelope.payload &&
      typeof envelope.payload === 'object' &&
      !Array.isArray(envelope.payload)
        ? envelope.payload
        : {};

    return {
      ok: true,
      data: dispatchAction(backend, envelope.action, rawPayload),
    };
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        error: { code: error.code, message: error.message },
      };
    }
    return {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'เกิดข้อผิดพลาดภายในระบบ',
      },
    };
  }
}
