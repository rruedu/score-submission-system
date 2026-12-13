import { describe, expect, it } from 'vitest';
import type { RoomOption, TeachingAssignmentSummary } from '@shared/index.js';
import {
  groupAndSortAssignments,
  isPeriodLockedOnAssignment,
  projectRoomPicker,
  pruneValidRoomKeys,
  resolveSelectedRoomTargets,
  sumMaxScores,
  toggleGradeRoomSelection,
  toggleRoomSelection,
} from '../src/utils/teachingAssignmentPlan.js';

function makeAssignment(
  overrides: Partial<TeachingAssignmentSummary> = {},
): TeachingAssignmentSummary {
  return {
    id: 'a-1',
    termId: 't-1',
    teacherId: 'u-1',
    teacherName: 'ครูสมศรี',
    gradeLevel: 'ม.1',
    room: '1',
    subjectCode: 'ค21101',
    subjectName: 'คณิตศาสตร์ 1',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    overrideUnlocks: {},
    submissionStatuses: {
      pre_midterm: 'not_started',
      midterm: 'not_started',
      post_midterm: 'not_started',
      final: 'not_started',
    },
    submittedAtByPeriod: {},
    visiblePeriods: [
      {
        periodKey: 'pre_midterm',
        status: 'open',
        maxScore: 25,
        submissionStatus: 'not_started',
      },
      {
        periodKey: 'midterm',
        status: 'locked',
        maxScore: 20,
        submissionStatus: 'submitted',
      },
    ],
    studentScope: 'whole_room',
    enrolledStudentIds: null,
    roomActiveStudentCount: 30,
    activeStudentCount: 30,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('teachingAssignmentPlan (pure in-process planner)', () => {
  it('sums max scores and validates 100-point rule', () => {
    expect(
      sumMaxScores({ pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 }),
    ).toEqual({ total: 100, isValid: true });

    expect(
      sumMaxScores({ pre_midterm: 20, midterm: 20, post_midterm: 20, final: 20 }),
    ).toEqual({ total: 80, isValid: false });

    expect(
      sumMaxScores({ pre_midterm: -10, midterm: 40, post_midterm: 40, final: 30 }),
    ).toEqual({ total: 110, isValid: false });
  });

  it('projects grade-grouped room picker with Thai numeric sorting, duplicate blocking, and batch toggles', () => {
    const rooms: RoomOption[] = [
      { gradeLevel: 'ม.2', room: '10', activeStudentCount: 28 },
      { gradeLevel: 'ม.1', room: '2', activeStudentCount: 31 },
      { gradeLevel: 'ม.1', room: '1', activeStudentCount: 30 },
      { gradeLevel: 'ม.2', room: '2', activeStudentCount: 29 },
      { gradeLevel: 'ม.10', room: '1', activeStudentCount: 25 },
    ];
    const assignments = [
      makeAssignment({
        id: 'a-dup',
        gradeLevel: 'ม.1',
        room: '1',
        subjectCode: ' ค21101 ',
      }),
    ];

    const projection = projectRoomPicker({
      rooms,
      assignments,
      draftSubjectCode: 'ค21101',
      selectedRoomKeys: ['ม.1::1', 'ม.1::2'],
    });

    // Thai numeric sort: ม.1 < ม.2 < ม.10, and room 2 < room 10
    expect(projection.groups.map((g) => g.gradeLevel)).toEqual([
      'ม.1',
      'ม.2',
      'ม.10',
    ]);
    expect(projection.groups[1]?.chips.map((c) => c.room.room)).toEqual([
      '2',
      '10',
    ]);

    // Duplicate room ม.1/1 is blocked and excluded from effectiveSelectedRoomKeys
    expect(projection.duplicateRoomKeys.has('ม.1::1')).toBe(true);
    expect(projection.effectiveSelectedRoomKeys).toEqual(['ม.1::2']);
    expect(projection.groups[0]?.selectableKeys).toEqual(['ม.1::2']);
    expect(projection.groups[0]?.allSelected).toBe(true);

    // Individual toggle ignores duplicate key
    expect(
      toggleRoomSelection(['ม.1::2'], 'ม.1::1', projection.duplicateRoomKeys),
    ).toEqual(['ม.1::2']);

    // Batch toggle selects all selectable keys in ม.2 then deselects them
    const m2Selectable = projection.groups[1]!.selectableKeys;
    const afterSelectM2 = toggleGradeRoomSelection(['ม.1::2'], m2Selectable);
    expect(afterSelectM2).toEqual(['ม.1::2', 'ม.2::2', 'ม.2::10']);
    expect(toggleGradeRoomSelection(afterSelectM2, m2Selectable)).toEqual([
      'ม.1::2',
    ]);

    // Prune stale keys when room list changes
    expect(pruneValidRoomKeys(['ม.1::2', 'ม.9::9'], rooms)).toEqual(['ม.1::2']);
    expect(resolveSelectedRoomTargets(['ม.1::2', 'ม.2::10'])).toEqual([
      { gradeLevel: 'ม.1', room: '2' },
      { gradeLevel: 'ม.2', room: '10' },
    ]);
  });

  it('groups and sorts Teaching Assignments in Thai numeric order and checks locked periods', () => {
    const a1 = makeAssignment({
      id: 'a1',
      subjectCode: 'ว21101',
      subjectName: 'วิทย์ 1',
      gradeLevel: 'ม.1',
      room: '10',
    });
    const a2 = makeAssignment({
      id: 'a2',
      subjectCode: 'ว21101',
      subjectName: 'วิทย์ 1',
      gradeLevel: 'ม.1',
      room: '2',
    });
    const a3 = makeAssignment({
      id: 'a3',
      subjectCode: 'ค21101',
      subjectName: 'คณิต 1',
      gradeLevel: 'ม.2',
      room: '1',
    });

    const groups = groupAndSortAssignments([a1, a2, a3]);
    expect(groups.map((g) => g.subjectCode)).toEqual(['ค21101', 'ว21101']);
    expect(groups[1]?.items.map((item) => item.room)).toEqual(['2', '10']);

    expect(isPeriodLockedOnAssignment(a1, 'midterm')).toBe(true);
    expect(isPeriodLockedOnAssignment(a1, 'pre_midterm')).toBe(false);
    expect(isPeriodLockedOnAssignment(a1, 'final')).toBe(false);
  });
});
