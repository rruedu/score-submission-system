import { describe, expect, it } from 'vitest';
import {
  createInMemorySheetStore,
  SHEET_HEADERS,
  type SheetName,
  type SheetRow,
  type SheetStore,
} from '../src/sheetStore.js';
import {
  assertCanDeleteAssignment,
  buildInitialAssignmentRow,
  buildVisiblePeriods,
  clearOverrideUnlockIfPresent,
  computeSubmissionAfterScoreEdit,
  parseTeachingAssignmentFields,
  patchOverrideUnlock,
  planScoreBatchUpdates,
  planSubmitGradingPeriod,
  resolveEffectivePeriodStatus,
  validateMaxScoresSum,
  validateUpdateAssignmentPlan,
} from '../src/teachingAssignmentPolicy.js';
import { loadTermSnapshot } from '../src/termSnapshot.js';

function makeAssignmentRow(overrides: SheetRow = {}): SheetRow {
  return {
    ...buildInitialAssignmentRow({
      assignmentId: 'a-1',
      termId: 'term-1',
      teacherId: 't-1',
      gradeLevel: 'ม.1',
      room: '1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์ 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      nowIso: '2026-12-13T00:00:00.000Z',
    }),
    ...overrides,
  };
}

describe('TeachingAssignmentPolicy (pure in-process governance)', () => {
  it('validates 4-period max score sums and effective period status rules', () => {
    expect(() =>
      validateMaxScoresSum({
        pre_midterm: 25,
        midterm: 20,
        post_midterm: 25,
        final: 30,
      }),
    ).not.toThrow();

    expect(() =>
      validateMaxScoresSum({
        pre_midterm: 25,
        midterm: 20,
        post_midterm: 25,
        final: 25,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    expect(() =>
      validateMaxScoresSum({
        pre_midterm: -5,
        midterm: 35,
        post_midterm: 35,
        final: 35,
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Hidden stays hidden even with override; past term stays locked even with override
    expect(resolveEffectivePeriodStatus(true, 'hidden', true)).toBe('hidden');
    expect(resolveEffectivePeriodStatus(false, 'open', true)).toBe('locked');
    expect(resolveEffectivePeriodStatus(true, 'locked', true)).toBe('open');
    expect(resolveEffectivePeriodStatus(true, 'locked', false)).toBe('locked');
  });

  it('patches and clears override_unlock_json cleanly without modifying untouched rows', () => {
    const base = makeAssignmentRow();
    expect(
      clearOverrideUnlockIfPresent(base, 'midterm', '2026-12-13T01:00:00.000Z'),
    ).toBeNull();

    const unlocked = patchOverrideUnlock(
      base,
      'midterm',
      true,
      '2026-12-13T01:00:00.000Z',
    );
    expect(parseTeachingAssignmentFields(unlocked).overrideUnlocks).toEqual({
      midterm: true,
    });

    const cleared = clearOverrideUnlockIfPresent(
      unlocked,
      'midterm',
      '2026-12-13T02:00:00.000Z',
    );
    expect(cleared).not.toBeNull();
    expect(parseTeachingAssignmentFields(cleared!).overrideUnlocks).toEqual({});
  });

  it('enforces max-score update guards lazily (locked period, override unlock, existing score floor)', () => {
    const row = makeAssignmentRow();
    let scoreReads = 0;

    // Unchanged max scores -> does not even invoke getExistingScoreRows
    validateUpdateAssignmentPlan({
      isTermActive: true,
      assignmentRow: row,
      teacherId: 't-1',
      subjectCode: 'ค21101',
      subjectName: 'คณิตศาสตร์พื้นฐาน 1',
      maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
      roomAssignments: [row],
      getGlobalPeriodStatus: () => 'locked',
      getExistingScoreRows: () => {
        scoreReads += 1;
        return [];
      },
    });
    expect(scoreReads).toBe(0);

    // Changing a locked period's max score -> rejected
    expect(() =>
      validateUpdateAssignmentPlan({
        isTermActive: true,
        assignmentRow: row,
        teacherId: 't-1',
        subjectCode: 'ค21101',
        subjectName: 'คณิตศาสตร์ 1',
        maxScores: { pre_midterm: 30, midterm: 15, post_midterm: 25, final: 30 },
        roomAssignments: [row],
        getGlobalPeriodStatus: (pk) => (pk === 'pre_midterm' ? 'locked' : 'open'),
        getExistingScoreRows: () => [],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Changing below an existing score -> rejected even when period is override-unlocked
    const unlockedRow = patchOverrideUnlock(
      row,
      'pre_midterm',
      true,
      '2026-12-13T01:00:00.000Z',
    );
    expect(() =>
      validateUpdateAssignmentPlan({
        isTermActive: true,
        assignmentRow: unlockedRow,
        teacherId: 't-1',
        subjectCode: 'ค21101',
        subjectName: 'คณิตศาสตร์ 1',
        maxScores: { pre_midterm: 20, midterm: 25, post_midterm: 25, final: 30 },
        roomAssignments: [unlockedRow],
        getGlobalPeriodStatus: (pk) => (pk === 'pre_midterm' ? 'locked' : 'open'),
        getExistingScoreRows: () => [{ student_id: 's-1', pre_midterm: '22' }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('guards assignment deletion, validates score batches, and transitions submission status', () => {
    const row = makeAssignmentRow();

    // Blank score rows still allow deletion
    expect(() =>
      assertCanDeleteAssignment({
        isTermActive: true,
        assignmentRow: row,
        existingScoreRows: [{ student_id: 's-1', pre_midterm: '' }],
      }),
    ).not.toThrow();

    // Any numeric score (including 0) blocks deletion
    expect(() =>
      assertCanDeleteAssignment({
        isTermActive: true,
        assignmentRow: row,
        existingScoreRows: [{ student_id: 's-1', pre_midterm: '0' }],
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    const visiblePeriods = buildVisiblePeriods(
      parseTeachingAssignmentFields(row),
      true,
      (pk) => (pk === 'pre_midterm' ? 'open' : 'hidden'),
    );

    const planned = planScoreBatchUpdates({
      isTermActive: true,
      assignmentRow: row,
      visiblePeriods,
      activeStudentIds: new Set(['s-1', 's-2']),
      updates: [
        { studentId: 's-1', periodKey: 'pre_midterm', value: 20 },
        { studentId: 's-2', periodKey: 'pre_midterm', value: null },
      ],
    });
    expect([...planned.touchedPeriods]).toEqual(['pre_midterm']);

    const afterEdit = computeSubmissionAfterScoreEdit({
      assignmentRow: row,
      touchedPeriods: planned.touchedPeriods,
      activeStudentIds: ['s-1', 's-2'],
      scoreByStudentId: new Map([
        ['s-1', { pre_midterm: '20' }],
        ['s-2', { pre_midterm: '' }],
      ]),
    });
    expect(afterEdit.submissionStatuses.pre_midterm).toBe('draft');

    // Incomplete scores cannot submit
    expect(() =>
      planSubmitGradingPeriod({
        isTermActive: true,
        assignmentRow: row,
        visiblePeriods,
        students: [
          { scores: { pre_midterm: 20 } },
          { scores: { pre_midterm: null } },
        ],
        periodKey: 'pre_midterm',
        nowIso: '2026-12-13T05:00:00.000Z',
      }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));

    // Complete scores succeed and record submittedAt
    const submitted = planSubmitGradingPeriod({
      isTermActive: true,
      assignmentRow: row,
      visiblePeriods,
      students: [
        { scores: { pre_midterm: 20 } },
        { scores: { pre_midterm: 15 } },
      ],
      periodKey: 'pre_midterm',
      nowIso: '2026-12-13T05:00:00.000Z',
    });
    expect(submitted.submissionStatuses.pre_midterm).toBe('submitted');
    expect(submitted.submittedAtByPeriod.pre_midterm).toBe(
      '2026-12-13T05:00:00.000Z',
    );
  });

  it('hydrates TermSnapshot sheets lazily on demand without manual include flags', () => {
    const inner = createInMemorySheetStore();
    for (const sheetName of [
      'Terms',
      'PeriodControls',
      'Students',
      'Users',
      'TeachingAssignments',
      'Scores',
    ] as const) {
      inner.ensureSheet(sheetName, SHEET_HEADERS[sheetName]);
    }
    inner.appendRows('Terms', [
      {
        term_id: 'term-1',
        academic_year: '2569',
        term_number: '1',
        display_label: '1/2569',
        is_active: 'true',
        created_at: '2026-12-13T00:00:00.000Z',
      },
    ]);
    inner.appendRows('Students', [
      {
        student_id: 's-1',
        term_id: 'term-1',
        student_code: '69001',
        full_name: 'นักเรียน หนึ่ง',
        grade_level: 'ม.1',
        room: '1',
        seat_number: '1',
        status: 'active',
        created_at: '2026-12-13T00:00:00.000Z',
        updated_at: '2026-12-13T00:00:00.000Z',
      },
    ]);

    const reads = new Map<SheetName, number>();
    const tracked: SheetStore = {
      ...inner,
      getRows(name) {
        reads.set(name, (reads.get(name) ?? 0) + 1);
        return inner.getRows(name);
      },
    };

    const snapshot = loadTermSnapshot(tracked, 'term-1');
    expect(snapshot.listRoomOptions()).toEqual([
      { gradeLevel: 'ม.1', room: '1', activeStudentCount: 1 },
    ]);
    expect(reads.get('Terms')).toBe(1);
    expect(reads.get('Students')).toBe(1);
    expect(reads.get('PeriodControls') ?? 0).toBe(0);
    expect(reads.get('Users') ?? 0).toBe(0);
    expect(reads.get('TeachingAssignments') ?? 0).toBe(0);
    expect(reads.get('Scores') ?? 0).toBe(0);
  });
});
