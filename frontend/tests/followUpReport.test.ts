import type { RoomScoreReportData } from '@shared/index.js';
import { describe, expect, it } from 'vitest';
import { buildRoomFollowUpSummary } from '../src/utils/followUpReport.js';

const SAMPLE_REPORT: RoomScoreReportData = {
  term: {
    id: 'term-1',
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    isActive: true,
    createdAt: '',
    periodControls: [
      { periodKey: 'pre_midterm', status: 'open', studentReleased: false, updatedAt: '' },
      { periodKey: 'midterm', status: 'locked', studentReleased: false, updatedAt: '' },
    ],
  },
  gradeLevel: 'ม.1',
  room: '1',
  visiblePeriodKeys: ['pre_midterm', 'midterm'],
  students: [
    {
      studentId: 's-1',
      studentCode: '69001',
      fullName: 'เด็กชายกิตติ',
      seatNumber: 1,
    },
    {
      studentId: 's-2',
      studentCode: '69002',
      fullName: 'เด็กหญิงมานี',
      seatNumber: 2,
    },
    {
      studentId: 's-3',
      studentCode: '69003',
      fullName: 'เด็กชายปิติ',
      seatNumber: 3,
    },
  ],
  assignments: [
    {
      assignmentId: 'a-math',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      teacherName: 'ครูสมชาย',
      maxScores: { pre_midterm: 30, midterm: 0, post_midterm: 40, final: 30 },
      submissionStatuses: {
        pre_midterm: 'submitted',
        midterm: 'not_started',
        post_midterm: 'not_started',
        final: 'not_started',
      },
      enrolledStudentIds: null,
      scoresByStudentId: {
        's-1': { pre_midterm: 28, midterm: null }, // pass, midterm max=0 skipped
        's-2': { pre_midterm: 15, midterm: null }, // exact half -> pass!
        's-3': { pre_midterm: 14.5, midterm: null }, // below half -> flagged!
      },
    },
    {
      assignmentId: 'a-sci',
      subjectCode: 'ว21101',
      subjectName: 'วิทยาศาสตร์ 1',
      teacherName: 'ครูสมศรี',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      submissionStatuses: {
        pre_midterm: 'draft',
        midterm: 'submitted',
        post_midterm: 'not_started',
        final: 'not_started',
      },
      enrolledStudentIds: null,
      scoresByStudentId: {
        's-1': { pre_midterm: 0, midterm: null }, // pre_midterm 0/25 below half, midterm missing
        's-2': { pre_midterm: 12.5, midterm: 10 }, // both exact half -> pass all!
        's-3': { pre_midterm: null, midterm: 8 }, // pre_midterm missing, midterm 8/20 below half
      },
    },
  ],
  advisors: {
    advisor1TeacherId: '',
    advisor1Name: '',
    advisor2TeacherId: '',
    advisor2Name: '',
  },
};

describe('followUpReport pure below-half & missing score derivation', () => {
  it('flags only entered scores strictly below half by default, ignoring exact half, blanks, and maxScore=0 periods', () => {
    const summary = buildRoomFollowUpSummary(
      SAMPLE_REPORT,
      SAMPLE_REPORT.students,
      ['pre_midterm', 'midterm'],
      { includeMissing: false },
    );

    expect(summary.totalStudentCount).toBe(3);
    expect(summary.flaggedStudentCount).toBe(2); // s-1 and s-3 (s-2 exact half passes!)
    expect(summary.passedAllStudentCount).toBe(1);
    expect(summary.belowHalfIssueCount).toBe(3); // s-1 sci pre, s-3 math pre, s-3 sci mid
    expect(summary.missingIssueCount).toBe(0);

    // Student-first grouping
    expect(summary.byStudent.map((r) => r.student.studentId)).toEqual([
      's-1',
      's-3',
    ]);
    expect(summary.byStudent[0]?.subjects).toHaveLength(1);
    expect(summary.byStudent[0]?.subjects[0]?.issues).toEqual([
      expect.objectContaining({
        periodKey: 'pre_midterm',
        kind: 'below_half',
        displayText: '0 / 25',
      }),
    ]);
    expect(summary.byStudent[1]?.subjects).toHaveLength(2);

    // Subject-first grouping
    expect(summary.bySubject.map((g) => g.subjectCode)).toEqual([
      'ค21101',
      'ว21101',
    ]);
    expect(summary.bySubject[0]?.students).toHaveLength(1);
    expect(summary.bySubject[0]?.students[0]?.student.studentId).toBe('s-3');
    expect(summary.bySubject[1]?.students.map((s) => s.student.studentId)).toEqual([
      's-1',
      's-3',
    ]);
  });

  it('includes missing score cells when includeMissing is enabled while still skipping maxScore=0 periods', () => {
    const summary = buildRoomFollowUpSummary(
      SAMPLE_REPORT,
      SAMPLE_REPORT.students,
      ['pre_midterm', 'midterm'],
      { includeMissing: true },
    );

    // Math midterm has maxScore = 0 -> must NEVER be flagged as missing!
    expect(summary.flaggedStudentCount).toBe(2); // s-2 still passes all!
    expect(summary.belowHalfIssueCount).toBe(3);
    expect(summary.missingIssueCount).toBe(2); // s-1 sci midterm + s-3 sci pre_midterm
    expect(summary.totalIssueCount).toBe(5);

    const s1SciIssues = summary.byStudent[0]?.subjects[0]?.issues ?? [];
    expect(s1SciIssues).toEqual([
      expect.objectContaining({
        periodKey: 'pre_midterm',
        kind: 'below_half',
        displayText: '0 / 25',
      }),
      expect.objectContaining({
        periodKey: 'midterm',
        kind: 'missing',
        displayText: 'ยังไม่กรอก / 20',
      }),
    ]);
  });

  it('returns zero flagged students when filtering to a student who passed every selected period', () => {
    const summary = buildRoomFollowUpSummary(
      SAMPLE_REPORT,
      [SAMPLE_REPORT.students[1]!], // s-2 only
      ['pre_midterm', 'midterm'],
      { includeMissing: true },
    );

    expect(summary.totalStudentCount).toBe(1);
    expect(summary.flaggedStudentCount).toBe(0);
    expect(summary.passedAllStudentCount).toBe(1);
    expect(summary.byStudent).toEqual([]);
    expect(summary.bySubject).toEqual([]);
  });
});
