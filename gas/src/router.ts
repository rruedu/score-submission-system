import {
  ApiError,
  type ApiResponse,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type MaxScoresByPeriod,
  type ScoreCellUpdate,
  type StudentStatus,
} from '@shared/index.js';
import type { Backend } from './backend.js';

export interface ActionEnvelope {
  action: string;
  payload?: Record<string, unknown>;
}

const requireString = (
  payload: Record<string, unknown>,
  key: string,
): string => {
  const value = payload[key];
  if (typeof value !== 'string') {
    throw new ApiError('VALIDATION_ERROR', `Missing or invalid field: ${key}`);
  }
  return value;
};

export function handleAction(
  backend: Backend,
  envelope: ActionEnvelope,
): ApiResponse<unknown> {
  try {
    const payload = envelope.payload ?? {};

    switch (envelope.action) {
      case 'login':
        return {
          ok: true,
          data: backend.login({
            username: requireString(payload, 'username'),
            password: requireString(payload, 'password'),
          }),
        };
      case 'getSession':
        return {
          ok: true,
          data: backend.getSession(requireString(payload, 'token')),
        };
      case 'logout':
        backend.logout(requireString(payload, 'token'));
        return { ok: true, data: null };
      case 'changePassword':
        backend.changePassword({
          token: requireString(payload, 'token'),
          currentPassword: requireString(payload, 'currentPassword'),
          newPassword: requireString(payload, 'newPassword'),
        });
        return { ok: true, data: null };

      case 'listTeachers':
        return {
          ok: true,
          data: backend.listTeachers(requireString(payload, 'token')),
        };
      case 'createTeacher':
        return {
          ok: true,
          data: backend.createTeacher({
            token: requireString(payload, 'token'),
            username: requireString(payload, 'username'),
            fullName: requireString(payload, 'fullName'),
            initialPassword: requireString(payload, 'initialPassword'),
          }),
        };
      case 'updateTeacher':
        return {
          ok: true,
          data: backend.updateTeacher({
            token: requireString(payload, 'token'),
            teacherId: requireString(payload, 'teacherId'),
            fullName: requireString(payload, 'fullName'),
            status: payload.status === 'disabled' ? 'disabled' : 'active',
          }),
        };
      case 'resetTeacherPassword':
        backend.resetTeacherPassword({
          token: requireString(payload, 'token'),
          teacherId: requireString(payload, 'teacherId'),
          newPassword: requireString(payload, 'newPassword'),
        });
        return { ok: true, data: null };
      case 'bulkImportTeachers':
        if (!Array.isArray(payload.rows)) {
          throw new ApiError('VALIDATION_ERROR', 'Missing or invalid field: rows');
        }
        return {
          ok: true,
          data: backend.bulkImportTeachers({
            token: requireString(payload, 'token'),
            rows: payload.rows,
          }),
        };

      case 'listTerms':
        return {
          ok: true,
          data: backend.listTerms(requireString(payload, 'token')),
        };
      case 'createTerm':
        return {
          ok: true,
          data: backend.createTerm({
            token: requireString(payload, 'token'),
            academicYear: requireString(payload, 'academicYear'),
            termNumber: requireString(payload, 'termNumber'),
            displayLabel: requireString(payload, 'displayLabel'),
            activate: Boolean(payload.activate),
          }),
        };
      case 'setActiveTerm':
        return {
          ok: true,
          data: backend.setActiveTerm({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
          }),
        };
      case 'setGradingPeriodStatus':
        return {
          ok: true,
          data: backend.setGradingPeriodStatus({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
            periodKey: requireString(payload, 'periodKey') as GradingPeriodKey,
            status: requireString(payload, 'status') as GradingPeriodStatus,
          }),
        };

      case 'listStudents':
        return {
          ok: true,
          data: backend.listStudents({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
            gradeLevel:
              typeof payload.gradeLevel === 'string'
                ? payload.gradeLevel
                : undefined,
            room: typeof payload.room === 'string' ? payload.room : undefined,
          }),
        };
      case 'listAvailableRooms':
        return {
          ok: true,
          data: backend.listAvailableRooms(
            requireString(payload, 'token'),
            requireString(payload, 'termId'),
          ),
        };
      case 'upsertStudent':
        return {
          ok: true,
          data: backend.upsertStudent({
            token: requireString(payload, 'token'),
            studentId:
              typeof payload.studentId === 'string'
                ? payload.studentId
                : undefined,
            termId: requireString(payload, 'termId'),
            studentCode: requireString(payload, 'studentCode'),
            fullName: requireString(payload, 'fullName'),
            gradeLevel: requireString(payload, 'gradeLevel'),
            room: requireString(payload, 'room'),
            seatNumber: Number(payload.seatNumber),
            status: (payload.status === 'withdrawn'
              ? 'withdrawn'
              : 'active') as StudentStatus,
          }),
        };
      case 'bulkImportStudents':
        if (!Array.isArray(payload.rows)) {
          throw new ApiError('VALIDATION_ERROR', 'Missing or invalid field: rows');
        }
        return {
          ok: true,
          data: backend.bulkImportStudents({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
            rows: payload.rows,
          }),
        };

      case 'listTeachingAssignments':
        return {
          ok: true,
          data: backend.listTeachingAssignments(
            requireString(payload, 'token'),
            requireString(payload, 'termId'),
          ),
        };
      case 'createTeachingAssignment':
        return {
          ok: true,
          data: backend.createTeachingAssignment({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
            gradeLevel: requireString(payload, 'gradeLevel'),
            room: requireString(payload, 'room'),
            subjectCode: requireString(payload, 'subjectCode'),
            subjectName: requireString(payload, 'subjectName'),
            maxScores: payload.maxScores as MaxScoresByPeriod,
          }),
        };
      case 'updateTeachingAssignment':
        return {
          ok: true,
          data: backend.updateTeachingAssignment({
            token: requireString(payload, 'token'),
            assignmentId: requireString(payload, 'assignmentId'),
            subjectCode: requireString(payload, 'subjectCode'),
            subjectName: requireString(payload, 'subjectName'),
            maxScores: payload.maxScores as MaxScoresByPeriod,
          }),
        };
      case 'getTeachingAssignmentDetail':
        return {
          ok: true,
          data: backend.getTeachingAssignmentDetail(
            requireString(payload, 'token'),
            requireString(payload, 'assignmentId'),
          ),
        };
      case 'saveScoreBatch':
        if (!Array.isArray(payload.updates)) {
          throw new ApiError('VALIDATION_ERROR', 'Missing or invalid field: updates');
        }
        return {
          ok: true,
          data: backend.saveScoreBatch({
            token: requireString(payload, 'token'),
            assignmentId: requireString(payload, 'assignmentId'),
            updates: payload.updates as ScoreCellUpdate[],
          }),
        };
      case 'submitGradingPeriod':
        return {
          ok: true,
          data: backend.submitGradingPeriod({
            token: requireString(payload, 'token'),
            assignmentId: requireString(payload, 'assignmentId'),
            periodKey: requireString(payload, 'periodKey') as GradingPeriodKey,
          }),
        };

      case 'getAdminDashboard':
        return {
          ok: true,
          data: backend.getAdminDashboard(
            requireString(payload, 'token'),
            requireString(payload, 'termId'),
          ),
        };
      case 'setPeriodOverrideUnlock':
        return {
          ok: true,
          data: backend.setPeriodOverrideUnlock({
            token: requireString(payload, 'token'),
            assignmentId: requireString(payload, 'assignmentId'),
            periodKey: requireString(payload, 'periodKey') as GradingPeriodKey,
            unlocked: Boolean(payload.unlocked),
          }),
        };
      case 'getConsolidatedExportData':
        return {
          ok: true,
          data: backend.getConsolidatedExportData({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
            gradeLevel: requireString(payload, 'gradeLevel'),
            room: requireString(payload, 'room'),
          }),
        };
      case 'getRoomScoreReport':
        return {
          ok: true,
          data: backend.getRoomScoreReport({
            token: requireString(payload, 'token'),
            termId: requireString(payload, 'termId'),
            gradeLevel: requireString(payload, 'gradeLevel'),
            room: requireString(payload, 'room'),
          }),
        };

      case 'getSchoolProfile':
        return {
          ok: true,
          data: backend.getSchoolProfile(),
        };
      case 'updateSchoolProfile':
        return {
          ok: true,
          data: backend.updateSchoolProfile({
            token: requireString(payload, 'token'),
            schoolName: requireString(payload, 'schoolName'),
            logoDataUrl:
              typeof payload.logoDataUrl === 'string' ? payload.logoDataUrl : null,
            directorName:
              typeof payload.directorName === 'string'
                ? payload.directorName
                : undefined,
            directorTitle:
              typeof payload.directorTitle === 'string'
                ? payload.directorTitle
                : undefined,
          }),
        };

      case 'getSignatureDirectory':
        return {
          ok: true,
          data: backend.getSignatureDirectory(requireString(payload, 'token')),
        };
      case 'updateMySignature':
        return {
          ok: true,
          data: backend.updateMySignature({
            token: requireString(payload, 'token'),
            signatureDataUrl:
              typeof payload.signatureDataUrl === 'string'
                ? payload.signatureDataUrl
                : null,
          }),
        };
      case 'updateTeacherSignature':
        return {
          ok: true,
          data: backend.updateTeacherSignature({
            token: requireString(payload, 'token'),
            teacherId: requireString(payload, 'teacherId'),
            signatureDataUrl:
              typeof payload.signatureDataUrl === 'string'
                ? payload.signatureDataUrl
                : null,
          }),
        };
      case 'updateDirectorSignature':
        return {
          ok: true,
          data: backend.updateDirectorSignature({
            token: requireString(payload, 'token'),
            signatureDataUrl:
              typeof payload.signatureDataUrl === 'string'
                ? payload.signatureDataUrl
                : null,
          }),
        };

      default:
        throw new ApiError('NOT_FOUND', `Unknown action: ${envelope.action}`);
    }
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
