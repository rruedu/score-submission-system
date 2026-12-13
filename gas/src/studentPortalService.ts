import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type GradingPeriodKey,
  type StudentGetScoreViewInput,
  type StudentPeriodScoreCell,
  type StudentPortalAssignmentRow,
  type StudentPortalProfile,
  type StudentScoreViewData,
  type StudentTermOption,
} from '@shared/index.js';
import type { ServiceContext } from './context.js';
import type { SheetRow } from './sheetStore.js';
import { requireActiveStudentSession } from './studentAuthService.js';
import {
  getCachedRoomScoreSnapshot,
  getCachedStudentRowsByCode,
  getCachedStudentTermsSnapshot,
  ownRecordGet,
} from './studentPortalCache.js';

const PERIOD_INDEX_BY_KEY: Record<GradingPeriodKey, 0 | 1 | 2 | 3> = {
  pre_midterm: 0,
  midterm: 1,
  post_midterm: 2,
  final: 3,
};

function toStudentPortalProfile(row: SheetRow): StudentPortalProfile {
  const parsedSeat = Number(row.seat_number ?? '0');
  return {
    studentCode: (row.student_code ?? '').trim(),
    fullName: row.full_name ?? '',
    gradeLevel: row.grade_level ?? '',
    room: row.room ?? '',
    seatNumber: Number.isFinite(parsedSeat) ? parsedSeat : 0,
  };
}

export function createStudentPortalService(ctx: ServiceContext) {
  return {
    studentGetScoreView(input: StudentGetScoreViewInput): StudentScoreViewData {
      const activeStudent = requireActiveStudentSession(ctx, input.token);

      const studentRowByTermId = new Map<string, SheetRow>();
      for (const row of getCachedStudentRowsByCode(
        ctx,
        activeStudent.studentCode,
      )) {
        const termId = row.term_id ?? '';
        if (termId) {
          studentRowByTermId.set(termId, row);
        }
      }

      const termsSnapshot = getCachedStudentTermsSnapshot(ctx);
      const matchingTerms = termsSnapshot.terms.filter((term) =>
        studentRowByTermId.has(term.termId),
      );
      const availableTerms: StudentTermOption[] = matchingTerms.map((term) => ({
        termId: term.termId,
        displayLabel: term.displayLabel,
        isActive: term.isActive,
      }));
      const termEntryById = new Map(
        matchingTerms.map((term) => [term.termId, term]),
      );

      const requestedTermId = input.termId?.trim() || activeStudent.termId;
      const selectedTermEntry = termEntryById.get(requestedTermId);
      const selectedStudentRow = studentRowByTermId.get(requestedTermId);
      if (!selectedTermEntry || !selectedStudentRow) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียนของนักเรียน');
      }

      const selectedTerm: StudentTermOption = {
        termId: selectedTermEntry.termId,
        displayLabel: selectedTermEntry.displayLabel,
        isActive: selectedTermEntry.isActive,
      };
      const student = toStudentPortalProfile(selectedStudentRow);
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

      const roomSnapshot = getCachedRoomScoreSnapshot(
        ctx,
        selectedTerm.termId,
        student.gradeLevel,
        student.room,
      );
      const studentId = selectedStudentRow.student_id ?? '';
      const studentScoresByAssignment = ownRecordGet(
        roomSnapshot.scoresByStudentId,
        studentId,
      );

      const assignments: StudentPortalAssignmentRow[] =
        roomSnapshot.assignments.map((assignment) => {
          const scoreTuple = ownRecordGet(
            studentScoresByAssignment,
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
            const idx = PERIOD_INDEX_BY_KEY[periodKey];
            const maxScore = assignment.maxScores[idx];
            releasedMaxTotal += maxScore;

            if (assignment.submissionStatuses[idx] !== 'submitted') {
              periods[periodKey] = {
                status: 'pending',
                maxScore,
              };
              continue;
            }

            const value = scoreTuple ? scoreTuple[idx] : null;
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
