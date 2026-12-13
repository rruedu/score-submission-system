import type {
  GradingPeriodKey,
  ScoreCellUpdate,
  TeachingAssignmentDetail,
} from '@shared/index.js';
import { sumVisibleScores } from './scoreSummary.js';

export interface ParsedScoreInput {
  valid: boolean;
  numeric: number | null;
  error: string | null;
}

export interface PeriodFilledCount {
  filledCount: number;
  totalCount: number;
}

export interface DerivedScoreGridState {
  dirtyUpdates: ScoreCellUpdate[];
  cellErrors: Record<string, string>;
  rowTotals: Record<string, number | null>;
  openPeriodsAllFilled: Partial<Record<GradingPeriodKey, boolean>>;
  openPeriodFilledCounts: Partial<Record<GradingPeriodKey, PeriodFilledCount>>;
}

export function cellKey(studentId: string, periodKey: GradingPeriodKey): string {
  return `${studentId}::${periodKey}`;
}

export function formatScoreValue(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export function parseScoreInput(
  raw: string,
  maxScore: number,
): ParsedScoreInput {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: true, numeric: null, error: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { valid: false, numeric: null, error: 'ต้องเป็นตัวเลข' };
  }
  if (num < 0 || num > maxScore) {
    return {
      valid: false,
      numeric: null,
      error: `ต้องอยู่ระหว่าง 0 ถึง ${maxScore}`,
    };
  }
  return { valid: true, numeric: num, error: null };
}

export function buildDraftCells(
  detail: TeachingAssignmentDetail,
): Record<string, string> {
  const drafts: Record<string, string> = {};
  for (const student of detail.students) {
    for (const period of detail.assignment.visiblePeriods) {
      drafts[cellKey(student.studentId, period.periodKey)] = formatScoreValue(
        student.scores[period.periodKey],
      );
    }
  }
  return drafts;
}

export function deriveScoreGridState(
  detail: TeachingAssignmentDetail | null,
  draftCells: Readonly<Record<string, string>>,
): DerivedScoreGridState {
  const dirtyUpdates: ScoreCellUpdate[] = [];
  const cellErrors: Record<string, string> = {};
  const rowTotals: Record<string, number | null> = {};
  const openPeriodsAllFilled: Partial<Record<GradingPeriodKey, boolean>> = {};
  const openPeriodFilledCounts: Partial<
    Record<GradingPeriodKey, PeriodFilledCount>
  > = {};

  if (!detail) {
    return {
      dirtyUpdates,
      cellErrors,
      rowTotals,
      openPeriodsAllFilled,
      openPeriodFilledCounts,
    };
  }

  const visiblePeriods = detail.assignment.visiblePeriods;
  const visibleKeys = visiblePeriods.map((p) => p.periodKey);
  const totalStudents = detail.students.length;
  const hasStudents = totalStudents > 0;
  for (const period of visiblePeriods) {
    if (period.status === 'open') {
      openPeriodsAllFilled[period.periodKey] = hasStudents;
      openPeriodFilledCounts[period.periodKey] = {
        filledCount: 0,
        totalCount: totalStudents,
      };
    }
  }

  for (const student of detail.students) {
    const draftNumeric: Partial<Record<GradingPeriodKey, number | null>> = {};

    for (const period of visiblePeriods) {
      const key = cellKey(student.studentId, period.periodKey);
      const draftRaw = draftCells[key] ?? '';
      const parsed = parseScoreInput(draftRaw, period.maxScore);
      draftNumeric[period.periodKey] = parsed.valid ? parsed.numeric : null;

      if (period.status !== 'open') {
        continue;
      }

      if (draftRaw.trim() === '' || !parsed.valid) {
        openPeriodsAllFilled[period.periodKey] = false;
      } else {
        const counter = openPeriodFilledCounts[period.periodKey];
        if (counter) {
          counter.filledCount += 1;
        }
      }

      if (!parsed.valid && parsed.error) {
        cellErrors[key] = parsed.error;
      }

      const originalRaw = formatScoreValue(student.scores[period.periodKey]);
      if (draftRaw.trim() !== originalRaw.trim()) {
        dirtyUpdates.push({
          studentId: student.studentId,
          periodKey: period.periodKey,
          value: parsed.valid ? parsed.numeric : null,
        });
      }
    }

    rowTotals[student.studentId] = sumVisibleScores(
      draftNumeric,
      visibleKeys,
    ).total;
  }

  return {
    dirtyUpdates,
    cellErrors,
    rowTotals,
    openPeriodsAllFilled,
    openPeriodFilledCounts,
  };
}

export function applyScoreGridPaste(
  detail: TeachingAssignmentDetail,
  prevDrafts: Readonly<Record<string, string>>,
  startRowIdx: number,
  startPeriodIdx: number,
  clipboardText: string,
): Record<string, string> {
  const matrix = clipboardText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line, idx, arr) => idx < arr.length - 1 || line !== '')
    .map((line) => line.split('\t'));

  const visiblePeriods = detail.assignment.visiblePeriods;
  const next: Record<string, string> = { ...prevDrafts };
  for (let r = 0; r < matrix.length; r += 1) {
    const student = detail.students[startRowIdx + r];
    if (!student) {
      continue;
    }
    const rowCells = matrix[r] ?? [];
    for (let c = 0; c < rowCells.length; c += 1) {
      const period = visiblePeriods[startPeriodIdx + c];
      if (!period || period.status !== 'open') {
        continue;
      }
      next[cellKey(student.studentId, period.periodKey)] = (
        rowCells[c] ?? ''
      ).trim();
    }
  }
  return next;
}

export function resolveNextGridCell(
  detail: TeachingAssignmentDetail,
  rowIdx: number,
  periodIdx: number,
  key: string,
): string | null {
  let nextRow = rowIdx;
  let nextCol = periodIdx;
  if (key === 'ArrowDown' || key === 'Enter') {
    nextRow += 1;
  } else if (key === 'ArrowUp') {
    nextRow -= 1;
  } else if (key === 'ArrowRight') {
    nextCol += 1;
  } else if (key === 'ArrowLeft') {
    nextCol -= 1;
  } else {
    return null;
  }

  const targetStudent = detail.students[nextRow];
  const targetPeriod = detail.assignment.visiblePeriods[nextCol];
  if (!targetStudent || !targetPeriod) {
    return null;
  }
  return cellKey(targetStudent.studentId, targetPeriod.periodKey);
}
