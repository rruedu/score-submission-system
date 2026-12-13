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
  compareAssignmentRows,
  indexPeriodControlsByTerm,
  parseMaxScores,
  parseScoreCell,
  parseStudentReleased,
  parseSubmissionStatuses,
} from './termSnapshot.js';

function compareTermRows(a: SheetRow, b: SheetRow): number {
  const aActive = a.is_active === 'true';
  const bActive = b.is_active === 'true';
  if (aActive !== bActive) {
    return aActive ? -1 : 1;
  }
  return (
    (b.academic_year ?? '').localeCompare(a.academic_year ?? '', 'en', {
      numeric: true,
    }) ||
    (b.term_number ?? '').localeCompare(a.term_number ?? '', 'en', {
      numeric: true,
    }) ||
    (b.display_label ?? '').localeCompare(a.display_label ?? '', 'th', {
      numeric: true,
    })
  );
}

function toStudentTermOption(row: SheetRow): StudentTermOption {
  return {
    termId: row.term_id ?? '',
    displayLabel: row.display_label ?? '',
    isActive: row.is_active === 'true',
  };
}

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
      for (const row of ctx.store.getRows('Students')) {
        if ((row.student_code ?? '').trim() !== activeStudent.studentCode) {
          continue;
        }
        const termId = row.term_id ?? '';
        if (termId) {
          studentRowByTermId.set(termId, row);
        }
      }

      const matchingTermRows = ctx.store
        .getRows('Terms')
        .filter((row) => Boolean(row.term_id && studentRowByTermId.has(row.term_id)))
        .sort(compareTermRows);

      const availableTerms = matchingTermRows.map(toStudentTermOption);
      const termById = new Map(
        availableTerms.map((term) => [term.termId, term]),
      );

      const requestedTermId = input.termId?.trim() || activeStudent.termId;
      const selectedTerm = termById.get(requestedTermId);
      const selectedStudentRow = studentRowByTermId.get(requestedTermId);
      if (!selectedTerm || !selectedStudentRow) {
        throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียนของนักเรียน');
      }

      const student = toStudentPortalProfile(selectedStudentRow);
      const controlsByKey = indexPeriodControlsByTerm(
        ctx.store.getRows('PeriodControls'),
      ).get(selectedTerm.termId);
      const releasedPeriodKeys = GRADING_PERIOD_ORDER.filter((periodKey) =>
        parseStudentReleased(controlsByKey?.get(periodKey)?.student_released),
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

      const matchingAssignments = ctx.store
        .getRows('TeachingAssignments')
        .filter(
          (row) =>
            row.term_id === selectedTerm.termId &&
            row.grade_level === student.gradeLevel &&
            row.room === student.room,
        )
        .sort(compareAssignmentRows);

      const teacherNameById = new Map<string, string>();
      for (const teacherRow of ctx.store.getRows('Users')) {
        teacherNameById.set(
          teacherRow.user_id ?? '',
          teacherRow.full_name ?? '',
        );
      }

      const assignmentIds = new Set(
        matchingAssignments.map((row) => row.assignment_id ?? ''),
      );
      const studentId = selectedStudentRow.student_id ?? '';
      const scoreByAssignmentId = new Map<string, SheetRow>();
      for (const scoreRow of ctx.store.getRows('Scores')) {
        const assignmentId = scoreRow.assignment_id ?? '';
        if (
          scoreRow.student_id === studentId &&
          assignmentIds.has(assignmentId)
        ) {
          scoreByAssignmentId.set(assignmentId, scoreRow);
        }
      }

      const assignments: StudentPortalAssignmentRow[] = matchingAssignments.map(
        (assignmentRow) => {
          const assignmentId = assignmentRow.assignment_id ?? '';
          const maxScores = parseMaxScores(assignmentRow);
          const submissionStatuses = parseSubmissionStatuses(assignmentRow);
          const scoreRow = scoreByAssignmentId.get(assignmentId);

          const periods: Partial<
            Record<GradingPeriodKey, StudentPeriodScoreCell>
          > = {};
          let earnedSum = 0;
          let hasNumericSubmitted = false;
          let releasedMaxTotal = 0;
          let hasBelowHalf = false;

          for (const periodKey of releasedPeriodKeys) {
            const maxScore = maxScores[periodKey];
            releasedMaxTotal += maxScore;

            if (submissionStatuses[periodKey] !== 'submitted') {
              periods[periodKey] = {
                status: 'pending',
                maxScore,
              };
              continue;
            }

            const value = parseScoreCell(scoreRow?.[periodKey]);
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
            assignmentId,
            subjectCode: assignmentRow.subject_code ?? '',
            subjectName: assignmentRow.subject_name ?? '',
            teacherName:
              teacherNameById.get(assignmentRow.teacher_id ?? '') ?? '',
            periods,
            releasedEarnedTotal: hasNumericSubmitted
              ? Number(earnedSum.toFixed(2))
              : null,
            releasedMaxTotal,
            hasBelowHalf,
          };
        },
      );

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
