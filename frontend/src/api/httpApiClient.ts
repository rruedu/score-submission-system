import {
  ApiError,
  type AcademicTerm,
  type AdminDashboardData,
  type ApiClient,
  type ApiResponse,
  type AuthenticatedAccount,
  type BulkImportResult,
  type ConsolidatedExportData,
  type LoginResult,
  type RoomOption,
  type RoomScoreReportData,
  type SchoolProfile,
  type SignatureDirectory,
  type StudentRecord,
  type TeacherAccountSummary,
  type TeacherSignatureEntry,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';

export function createHttpApiClient(
  webAppUrl: string,
  fetchImpl: typeof fetch = fetch,
): ApiClient {
  const invoke = async <T>(
    action: string,
    payload: Record<string, unknown>,
  ): Promise<T> => {
    const response = await fetchImpl(webAppUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({ action, payload }),
    });

    if (!response.ok) {
      throw new ApiError(
        'INTERNAL_ERROR',
        `การเชื่อมต่อเซิร์ฟเวอร์ล้มเหลว (${response.status})`,
      );
    }

    const result = (await response.json()) as ApiResponse<T>;
    if (!result.ok) {
      throw new ApiError(result.error.code, result.error.message);
    }
    return result.data;
  };

  return {
    login(input) {
      return invoke<LoginResult>('login', { ...input });
    },
    getSession(token) {
      return invoke<AuthenticatedAccount>('getSession', { token });
    },
    async logout(token) {
      await invoke<null>('logout', { token });
    },
    async changePassword(input) {
      await invoke<null>('changePassword', { ...input });
    },

    listTeachers(token) {
      return invoke<TeacherAccountSummary[]>('listTeachers', { token });
    },
    createTeacher(input) {
      return invoke<TeacherAccountSummary>('createTeacher', { ...input });
    },
    updateTeacher(input) {
      return invoke<TeacherAccountSummary>('updateTeacher', { ...input });
    },
    async resetTeacherPassword(input) {
      await invoke<null>('resetTeacherPassword', { ...input });
    },
    bulkImportTeachers(input) {
      return invoke<BulkImportResult>('bulkImportTeachers', { ...input });
    },

    listTerms(token) {
      return invoke<AcademicTerm[]>('listTerms', { token });
    },
    createTerm(input) {
      return invoke<AcademicTerm>('createTerm', { ...input });
    },
    setActiveTerm(input) {
      return invoke<AcademicTerm>('setActiveTerm', { ...input });
    },
    setGradingPeriodStatus(input) {
      return invoke<AcademicTerm>('setGradingPeriodStatus', { ...input });
    },

    listStudents(input) {
      return invoke<StudentRecord[]>('listStudents', { ...input });
    },
    listAvailableRooms(token, termId) {
      return invoke<RoomOption[]>('listAvailableRooms', { token, termId });
    },
    upsertStudent(input) {
      return invoke<StudentRecord>('upsertStudent', { ...input });
    },
    bulkImportStudents(input) {
      return invoke<BulkImportResult>('bulkImportStudents', { ...input });
    },

    listTeachingAssignments(token, termId) {
      return invoke<TeachingAssignmentSummary[]>('listTeachingAssignments', {
        token,
        termId,
      });
    },
    createTeachingAssignment(input) {
      return invoke<TeachingAssignmentSummary>('createTeachingAssignment', {
        ...input,
      });
    },
    updateTeachingAssignment(input) {
      return invoke<TeachingAssignmentSummary>('updateTeachingAssignment', {
        ...input,
      });
    },
    getTeachingAssignmentDetail(token, assignmentId) {
      return invoke<TeachingAssignmentDetail>('getTeachingAssignmentDetail', {
        token,
        assignmentId,
      });
    },
    saveScoreBatch(input) {
      return invoke<TeachingAssignmentDetail>('saveScoreBatch', { ...input });
    },
    submitGradingPeriod(input) {
      return invoke<TeachingAssignmentDetail>('submitGradingPeriod', {
        ...input,
      });
    },

    getAdminDashboard(token, termId) {
      return invoke<AdminDashboardData>('getAdminDashboard', { token, termId });
    },
    setPeriodOverrideUnlock(input) {
      return invoke<TeachingAssignmentSummary>('setPeriodOverrideUnlock', {
        ...input,
      });
    },
    getConsolidatedExportData(input) {
      return invoke<ConsolidatedExportData>('getConsolidatedExportData', {
        ...input,
      });
    },
    getRoomScoreReport(input) {
      return invoke<RoomScoreReportData>('getRoomScoreReport', {
        ...input,
      });
    },

    getSchoolProfile() {
      return invoke<SchoolProfile>('getSchoolProfile', {});
    },
    updateSchoolProfile(input) {
      return invoke<SchoolProfile>('updateSchoolProfile', { ...input });
    },

    getSignatureDirectory(token) {
      return invoke<SignatureDirectory>('getSignatureDirectory', { token });
    },
    updateMySignature(input) {
      return invoke<{ signatureDataUrl: string | null }>('updateMySignature', {
        ...input,
      });
    },
    updateTeacherSignature(input) {
      return invoke<TeacherSignatureEntry>('updateTeacherSignature', {
        ...input,
      });
    },
    updateDirectorSignature(input) {
      return invoke<{ directorSignatureDataUrl: string | null }>(
        'updateDirectorSignature',
        { ...input },
      );
    },
  };
}
