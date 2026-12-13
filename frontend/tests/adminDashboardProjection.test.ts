import { describe, expect, it } from 'vitest';
import type { AdminAssignmentRow, AdminDashboardData } from '@shared/index.js';
import { projectAdminDashboard } from '../src/utils/adminDashboard.js';

function makeRow(
  id: string,
  opts: {
    gradeLevel: string;
    room: string;
    teacherName: string;
    statuses?: Partial<AdminAssignmentRow['assignment']['submissionStatuses']>;
    overrideUnlocks?: AdminAssignmentRow['assignment']['overrideUnlocks'];
  },
): AdminAssignmentRow {
  return {
    assignment: {
      id,
      termId: 'term-1',
      teacherId: `t-${opts.teacherName}`,
      teacherName: opts.teacherName,
      gradeLevel: opts.gradeLevel,
      room: opts.room,
      subjectCode: `ว${id}`,
      subjectName: `วิชา ${id}`,
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      overrideUnlocks: opts.overrideUnlocks ?? {},
      submissionStatuses: {
        pre_midterm: 'submitted',
        midterm: 'draft',
        post_midterm: 'not_started',
        final: 'not_started',
        ...opts.statuses,
      },
      submittedAtByPeriod: {},
      visiblePeriods: [],
      studentScope: 'whole_room',
      enrolledStudentIds: null,
      roomActiveStudentCount: 30,
      activeStudentCount: 30,
      createdAt: '',
      updatedAt: '',
    },
    completionByPeriod: {
      pre_midterm: { enteredCount: 30, totalActiveCount: 30 },
      midterm: { enteredCount: 15, totalActiveCount: 30 },
      post_midterm: { enteredCount: 0, totalActiveCount: 30 },
      final: { enteredCount: 0, totalActiveCount: 30 },
    },
  };
}

function makeDashboard(isActive = true): AdminDashboardData {
  return {
    term: {
      id: 'term-1',
      academicYear: '2569',
      termNumber: '1',
      displayLabel: '1/2569',
      isActive,
      createdAt: '',
      periodControls: [
        {
          periodKey: 'pre_midterm',
          status: 'locked',
          studentReleased: true,
          updatedAt: '',
        },
        {
          periodKey: 'midterm',
          status: 'open',
          studentReleased: false,
          updatedAt: '',
        },
        {
          periodKey: 'post_midterm',
          status: 'hidden',
          studentReleased: false,
          updatedAt: '',
        },
        {
          periodKey: 'final',
          status: 'hidden',
          studentReleased: false,
          updatedAt: '',
        },
      ],
    },
    items: [
      makeRow('1', {
        gradeLevel: 'ม.1',
        room: '1',
        teacherName: 'ครูสมศรี',
        statuses: { pre_midterm: 'submitted', midterm: 'draft' },
        overrideUnlocks: { pre_midterm: true },
      }),
      makeRow('2', {
        gradeLevel: 'ม.1',
        room: '10',
        teacherName: 'ครูวิชัย',
        statuses: { pre_midterm: 'not_started', midterm: 'not_started' },
      }),
      makeRow('3', {
        gradeLevel: 'ม.2',
        room: '2',
        teacherName: 'ครูสมศรี',
        statuses: { pre_midterm: 'submitted', midterm: 'submitted' },
      }),
    ],
  };
}

describe('projectAdminDashboard (pure projection & KPI math)', () => {
  it('reconciles stale grade, room, and teacher filters across Academic Term switches and sorts numerically', () => {
    const dashboard = makeDashboard(true);
    const projected = projectAdminDashboard(dashboard, {
      gradeLevel: 'ม.6',
      room: '9',
      teacherName: 'ครูจากเทอมเก่า',
      periodKey: '',
      status: '',
    });

    expect(projected.grades).toEqual(['ม.1', 'ม.2']);
    expect(projected.rooms).toEqual(['1', '2', '10']);
    expect(projected.effectiveFilter).toEqual({
      gradeLevel: '',
      room: '',
      teacherName: '',
      periodKey: '',
      status: '',
    });
    expect(projected.rows).toHaveLength(3);
  });

  it('computes KPI slots across visible periods or selected period and filters cross-field period x status', () => {
    const dashboard = makeDashboard(true);

    // No period selected -> KPI counts only non-hidden periods (pre_midterm + midterm = 2 slots x 3 items = 6 slots)
    const allView = projectAdminDashboard(dashboard, {
      gradeLevel: '',
      room: '',
      teacherName: '',
      periodKey: '',
      status: '',
    });
    expect(allView.kpi).toEqual({
      assignmentCount: 3,
      totalSlots: 6,
      submittedSlots: 3, // row1 pre, row3 pre, row3 mid
      draftSlots: 1, // row1 mid
      notStartedSlots: 2, // row2 pre, row2 mid
      submittedPercent: 50,
    });

    // Period = midterm + status = submitted -> matches only row 3
    const filtered = projectAdminDashboard(dashboard, {
      gradeLevel: '',
      room: '',
      teacherName: '',
      periodKey: 'midterm',
      status: 'submitted',
    });
    expect(filtered.rows.map((r) => r.item.assignment.id)).toEqual(['3']);
    expect(filtered.kpi).toEqual({
      assignmentCount: 1,
      totalSlots: 1,
      submittedSlots: 1,
      draftSlots: 0,
      notStartedSlots: 0,
      submittedPercent: 100,
    });
  });

  it('pre-resolves override-unlock eligibility only on active terms with locked global periods', () => {
    const activeProjected = projectAdminDashboard(makeDashboard(true), {
      gradeLevel: 'ม.1',
      room: '1',
      teacherName: '',
      periodKey: '',
      status: '',
    });
    const cells = activeProjected.rows[0]!.periodCells;
    expect(cells[0]).toMatchObject({
      periodKey: 'pre_midterm',
      canToggleOverride: true,
      isOverridden: true,
    });
    expect(cells[1]).toMatchObject({
      periodKey: 'midterm',
      canToggleOverride: false,
      isOverridden: false,
    });

    // Past (inactive) term -> override unlock disabled even for locked global periods
    const pastProjected = projectAdminDashboard(makeDashboard(false), {
      gradeLevel: 'ม.1',
      room: '1',
      teacherName: '',
      periodKey: '',
      status: '',
    });
    expect(
      pastProjected.rows[0]!.periodCells.every((c) => !c.canToggleOverride),
    ).toBe(true);
  });
});
