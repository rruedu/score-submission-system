import {
  GRADING_PERIOD_LABELS,
  type GradingPeriodKey,
  type RoomScoreReportAssignment,
  type RoomScoreReportData,
  type RoomScoreReportStudent,
} from '@shared/index.js';

export type FollowUpIssueKind = 'below_half' | 'missing';

export interface FollowUpPeriodIssue {
  periodKey: GradingPeriodKey;
  periodLabel: string;
  value: number | null;
  maxScore: number;
  kind: FollowUpIssueKind;
  displayText: string;
}

export interface FollowUpSubjectDetail {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  issues: FollowUpPeriodIssue[];
}

export interface StudentFollowUpRow {
  student: RoomScoreReportStudent;
  subjects: FollowUpSubjectDetail[];
  totalIssueCount: number;
  belowHalfCount: number;
  missingCount: number;
}

export interface SubjectFollowUpStudentEntry {
  student: RoomScoreReportStudent;
  issues: FollowUpPeriodIssue[];
}

export interface SubjectFollowUpGroup {
  assignmentId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  students: SubjectFollowUpStudentEntry[];
  totalIssueCount: number;
  belowHalfCount: number;
  missingCount: number;
}

export interface RoomFollowUpSummary {
  totalStudentCount: number;
  flaggedStudentCount: number;
  passedAllStudentCount: number;
  totalIssueCount: number;
  belowHalfIssueCount: number;
  missingIssueCount: number;
  byStudent: StudentFollowUpRow[];
  bySubject: SubjectFollowUpGroup[];
}

function collectAssignmentIssuesForStudent(
  assignment: RoomScoreReportAssignment,
  studentId: string,
  activePeriodKeys: readonly GradingPeriodKey[],
  includeMissing: boolean,
): FollowUpPeriodIssue[] {
  const studentScores = assignment.scoresByStudentId[studentId] ?? {};
  const issues: FollowUpPeriodIssue[] = [];

  for (const periodKey of activePeriodKeys) {
    const maxScore = assignment.maxScores[periodKey] ?? 0;
    if (maxScore <= 0) {
      continue;
    }

    const value = studentScores[periodKey];
    if (value === null || value === undefined) {
      if (includeMissing) {
        issues.push({
          periodKey,
          periodLabel: GRADING_PERIOD_LABELS[periodKey],
          value: null,
          maxScore,
          kind: 'missing',
          displayText: `ยังไม่กรอก / ${maxScore}`,
        });
      }
      continue;
    }

    if (value < maxScore / 2) {
      issues.push({
        periodKey,
        periodLabel: GRADING_PERIOD_LABELS[periodKey],
        value,
        maxScore,
        kind: 'below_half',
        displayText: `${value} / ${maxScore}`,
      });
    }
  }

  return issues;
}

export function buildRoomFollowUpSummary(
  report: RoomScoreReportData,
  targetStudents: readonly RoomScoreReportStudent[],
  activePeriodKeys: readonly GradingPeriodKey[],
  options: { includeMissing: boolean },
): RoomFollowUpSummary {
  const byStudent: StudentFollowUpRow[] = [];
  const subjectMap = new Map<string, SubjectFollowUpGroup>();
  let belowHalfIssueCount = 0;
  let missingIssueCount = 0;

  for (const student of targetStudents) {
    const subjects: FollowUpSubjectDetail[] = [];
    let studentBelowHalf = 0;
    let studentMissing = 0;

    for (const assignment of report.assignments) {
      if (
        assignment.enrolledStudentIds !== null &&
        !assignment.enrolledStudentIds.includes(student.studentId)
      ) {
        continue;
      }
      const issues = collectAssignmentIssuesForStudent(
        assignment,
        student.studentId,
        activePeriodKeys,
        options.includeMissing,
      );
      if (issues.length === 0) {
        continue;
      }

      const belowHalf = issues.filter((i) => i.kind === 'below_half').length;
      const missing = issues.length - belowHalf;
      studentBelowHalf += belowHalf;
      studentMissing += missing;
      belowHalfIssueCount += belowHalf;
      missingIssueCount += missing;

      subjects.push({
        assignmentId: assignment.assignmentId,
        subjectCode: assignment.subjectCode,
        subjectName: assignment.subjectName,
        teacherName: assignment.teacherName,
        issues,
      });

      let group = subjectMap.get(assignment.assignmentId);
      if (!group) {
        group = {
          assignmentId: assignment.assignmentId,
          subjectCode: assignment.subjectCode,
          subjectName: assignment.subjectName,
          teacherName: assignment.teacherName,
          students: [],
          totalIssueCount: 0,
          belowHalfCount: 0,
          missingCount: 0,
        };
        subjectMap.set(assignment.assignmentId, group);
      }
      group.students.push({ student, issues });
      group.totalIssueCount += issues.length;
      group.belowHalfCount += belowHalf;
      group.missingCount += missing;
    }

    if (subjects.length > 0) {
      byStudent.push({
        student,
        subjects,
        totalIssueCount: studentBelowHalf + studentMissing,
        belowHalfCount: studentBelowHalf,
        missingCount: studentMissing,
      });
    }
  }

  const bySubject: SubjectFollowUpGroup[] = [];
  for (const assignment of report.assignments) {
    const group = subjectMap.get(assignment.assignmentId);
    if (group) {
      bySubject.push(group);
    }
  }

  return {
    totalStudentCount: targetStudents.length,
    flaggedStudentCount: byStudent.length,
    passedAllStudentCount: targetStudents.length - byStudent.length,
    totalIssueCount: belowHalfIssueCount + missingIssueCount,
    belowHalfIssueCount,
    missingIssueCount,
    byStudent,
    bySubject,
  };
}
