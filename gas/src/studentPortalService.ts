import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type GradingPeriodKey,
  type StudentGetScoreViewInput,
  type StudentPeriodScoreCell,
  type StudentPortalAssignmentRow,
  type StudentScoreViewData,
  type StudentTermOption,
} from '@shared/index.js';
import type { ServiceContext } from './context.js';
import {
  toStudentPortalProfile,
  verifyActiveStudentSession,
} from './studentAuthService.js';
import {
  readStudentRoomScores,
  type StudentPortalEnrollment,
} from './studentPortalCache.js';
import { isStudentEnrolledInAssignment } from './teachingAssignmentPolicy.js';

export function createStudentPortalService(ctx: ServiceContext) {
  return {
    studentGetScoreView(input: StudentGetScoreViewInput): StudentScoreViewData {
      const session = verifyActiveStudentSession(ctx, input.token);

      const enrollmentByTermId = new Map<string, StudentPortalEnrollment>();
      for (const enrollment of session.enrollments) {
        if (enrollment.termId) {
          enrollmentByTermId.set(enrollment.termId, enrollment);
        }
      }

      const matchingTerms = session.terms.filter((term) =>
        enrollmentByTermId.has(term.termId),
      );
      const availableTerms: StudentTermOption[] = matchingTerms.map((term) => ({
        termId: term.termId,
        displayLabel: term.displayLabel,
        isActive: term.isActive,
      }));
      const termEntryById = new Map(
        matchingTerms.map((term) => [term.termId, term]),
      );

      const requestedTermId = input.termId?.trim() || session.student.termId;
      const selectedTermEntry = termEntryById.get(requestedTermId);
      const selectedEnrollment = enrollmentByTermId.get(requestedTermId);
      if (!selectedTermEntry || !selectedEnrollment) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียนของนักเรียน');
      }

      const selectedTerm: StudentTermOption = {
        termId: selectedTermEntry.termId,
        displayLabel: selectedTermEntry.displayLabel,
        isActive: selectedTermEntry.isActive,
      };
      const student = toStudentPortalProfile(selectedEnrollment);
      const releasedPeriodKeys = GRADING_PERIOD_ORDER.filter((periodKey) =>
        selectedTermEntry.releasedPeriodKeys.includes(periodKey),
      );

      if (releasedPeriodKeys.length === 0) {
        return {
          selectedTerm,
          availableTerms,
          student,
          releasedPeriodKeys: [],
          assignments: [],
        };
      }

      const roomScores = readStudentRoomScores(
        ctx,
        selectedTerm.termId,
        student.gradeLevel,
        student.room,
      );

      const assignments: StudentPortalAssignmentRow[] = roomScores.assignments
        .filter((assignment) =>
          isStudentEnrolledInAssignment(
            assignment.enrolledStudentIds,
            selectedEnrollment.studentId,
          ),
        )
        .map((assignment) => {
          const studentScores = roomScores.getStudentAssignmentScores(
            selectedEnrollment.studentId,
            assignment.assignmentId,
          );
          const periods: Partial<
            Record<GradingPeriodKey, StudentPeriodScoreCell>
          > = {};
          let earnedSum = 0;
          let hasNumericSubmitted = false;
          let releasedMaxTotal = 0;
          let hasBelowHalf = false;

          for (const periodKey of releasedPeriodKeys) {
            const maxScore = assignment.maxScores[periodKey];
            releasedMaxTotal += maxScore;

            if (assignment.submissionStatuses[periodKey] !== 'submitted') {
              periods[periodKey] = {
                status: 'pending',
                maxScore,
              };
              continue;
            }

            const value = studentScores ? studentScores[periodKey] : null;
            const isBelowHalf =
              value !== null && maxScore > 0 && value < maxScore / 2;
            if (value !== null) {
              earnedSum += value;
              hasNumericSubmitted = true;
            }
            if (isBelowHalf) {
              hasBelowHalf = true;
            }
            periods[periodKey] = {
              status: 'submitted',
              value,
              maxScore,
              isBelowHalf,
            };
          }

          return {
            assignmentId: assignment.assignmentId,
            subjectCode: assignment.subjectCode,
            subjectName: assignment.subjectName,
            teacherName: assignment.teacherName,
            periods,
            releasedEarnedTotal: hasNumericSubmitted
              ? Number(earnedSum.toFixed(2))
              : null,
            releasedMaxTotal,
            hasBelowHalf,
          };
        });

      return {
        selectedTerm,
        availableTerms,
        student,
        releasedPeriodKeys,
        assignments,
      };
    },
  };
}
