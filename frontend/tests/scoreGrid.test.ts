import type { TeachingAssignmentDetail } from '@shared/index.js';
import { describe, expect, it } from 'vitest';
import {
  applyScoreGridPaste,
  buildDraftCells,
  cellKey,
  deriveScoreGridState,
  parseScoreInput,
  resolveNextGridCell,
} from '../src/utils/scoreGrid.js';

const SAMPLE_DETAIL: TeachingAssignmentDetail = {
  term: {
    id: 'term-1',
    academicYear: '2569',
    termNumber: '1',
    displayLabel: '1/2569',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    periodControls: [
      { periodKey: 'pre_midterm', status: 'open', studentReleased: false, updatedAt: '' },
      { periodKey: 'midterm', status: 'locked', studentReleased: false, updatedAt: '' },
    ],
  },
  assignment: {
    id: 'assign-1',
    termId: 'term-1',
    teacherId: 't-1',
    teacherName: 'ครูสมศรี',
    gradeLevel: 'ม.1',
    room: '1',
    subjectCode: 'ค21101',
    subjectName: 'คณิตศาสตร์ 1',
    maxScores: { pre_midterm: 25, midterm: 20, post_midterm: 25, final: 30 },
    overrideUnlocks: {},
    submissionStatuses: {
      pre_midterm: 'draft',
      midterm: 'submitted',
      post_midterm: 'not_started',
      final: 'not_started',
    },
    submittedAtByPeriod: {},
    visiblePeriods: [
      {
        periodKey: 'pre_midterm',
        status: 'open',
        maxScore: 25,
        submissionStatus: 'draft',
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
    roomActiveStudentCount: 2,
    activeStudentCount: 2,
    createdAt: '',
    updatedAt: '',
  },
  students: [
    {
      studentId: 's-1',
      studentCode: '69001',
      fullName: 'นักเรียน 1',
      seatNumber: 1,
      scores: { pre_midterm: 20, midterm: 15 },
    },
    {
      studentId: 's-2',
      studentCode: '69002',
      fullName: 'นักเรียน 2',
      seatNumber: 2,
      scores: { pre_midterm: null, midterm: 18 },
    },
  ],
};

describe('scoreGrid pure state, paste, navigation, and validation module', () => {
  it('validates score input consistently for blanks, zero, decimals, and out-of-range values', () => {
    expect(parseScoreInput('  ', 25)).toEqual({
      valid: true,
      numeric: null,
      error: null,
    });
    expect(parseScoreInput('0', 25)).toEqual({
      valid: true,
      numeric: 0,
      error: null,
    });
    expect(parseScoreInput('12.5', 25)).toEqual({
      valid: true,
      numeric: 12.5,
      error: null,
    });
    expect(parseScoreInput('abc', 25).valid).toBe(false);
    expect(parseScoreInput('-1', 25).valid).toBe(false);
    expect(parseScoreInput('25.5', 25).valid).toBe(false);
  });

  it('derives dirtyUpdates, cellErrors, rowTotals, and openPeriodsAllFilled in a single pass', () => {
    const initialDrafts = buildDraftCells(SAMPLE_DETAIL);
    const initialState = deriveScoreGridState(SAMPLE_DETAIL, initialDrafts);
    expect(initialState.dirtyUpdates).toEqual([]);
    expect(initialState.cellErrors).toEqual({});
    expect(initialState.rowTotals['s-1']).toBe(35);
    expect(initialState.rowTotals['s-2']).toBe(18);
    expect(initialState.openPeriodsAllFilled.pre_midterm).toBe(false);
    expect(initialState.openPeriodFilledCounts.pre_midterm).toEqual({
      filledCount: 1,
      totalCount: 2,
    });

    // Fill s-2 pre_midterm = 22 and clear s-1 pre_midterm -> dirty = 2, allFilled = false
    const editedDrafts = {
      ...initialDrafts,
      [cellKey('s-1', 'pre_midterm')]: '',
      [cellKey('s-2', 'pre_midterm')]: '22',
    };
    const editedState = deriveScoreGridState(SAMPLE_DETAIL, editedDrafts);
    expect(editedState.dirtyUpdates).toEqual([
      { studentId: 's-1', periodKey: 'pre_midterm', value: null },
      { studentId: 's-2', periodKey: 'pre_midterm', value: 22 },
    ]);
    expect(editedState.rowTotals['s-1']).toBe(15);
    expect(editedState.rowTotals['s-2']).toBe(40);
    expect(editedState.openPeriodsAllFilled.pre_midterm).toBe(false);

    // Put valid value for s-1 and invalid value for s-2
    const errorDrafts = {
      ...initialDrafts,
      [cellKey('s-1', 'pre_midterm')]: '25',
      [cellKey('s-2', 'pre_midterm')]: '99',
    };
    const errorState = deriveScoreGridState(SAMPLE_DETAIL, errorDrafts);
    expect(errorState.cellErrors[cellKey('s-2', 'pre_midterm')]).toContain('0 ถึง 25');
    expect(errorState.rowTotals['s-1']).toBe(40);
    expect(errorState.rowTotals['s-2']).toBe(18);
    expect(errorState.openPeriodsAllFilled.pre_midterm).toBe(false);
    expect(errorState.openPeriodFilledCounts.pre_midterm).toEqual({
      filledCount: 1,
      totalCount: 2,
    });
  });

  it('applies spreadsheet TSV paste only to Open cells and resolves keyboard navigation targets', () => {
    const initialDrafts = buildDraftCells(SAMPLE_DETAIL);
    const pasted = applyScoreGridPaste(
      SAMPLE_DETAIL,
      initialDrafts,
      0,
      0,
      '21\t99\r\n24\t88\r\n',
    );
    // pre_midterm (open) updated, midterm (locked) untouched
    expect(pasted[cellKey('s-1', 'pre_midterm')]).toBe('21');
    expect(pasted[cellKey('s-2', 'pre_midterm')]).toBe('24');
    expect(pasted[cellKey('s-1', 'midterm')]).toBe('15');
    expect(pasted[cellKey('s-2', 'midterm')]).toBe('18');

    expect(resolveNextGridCell(SAMPLE_DETAIL, 0, 0, 'ArrowDown')).toBe(
      cellKey('s-2', 'pre_midterm'),
    );
    expect(resolveNextGridCell(SAMPLE_DETAIL, 0, 0, 'Enter')).toBe(
      cellKey('s-2', 'pre_midterm'),
    );
    expect(resolveNextGridCell(SAMPLE_DETAIL, 0, 0, 'ArrowRight')).toBe(
      cellKey('s-1', 'midterm'),
    );
    expect(resolveNextGridCell(SAMPLE_DETAIL, 0, 0, 'ArrowUp')).toBeNull();
    expect(resolveNextGridCell(SAMPLE_DETAIL, 0, 0, 'Tab')).toBeNull();
  });
});
