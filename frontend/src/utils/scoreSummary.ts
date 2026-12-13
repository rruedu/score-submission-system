import type {
  GradingPeriodKey,
  MaxScoresByPeriod,
  ScoreValuesByPeriod,
} from '@shared/index.js';

export interface FormattedScoreCell {
  text: string;
  isBelowHalf: boolean;
}

export function sumVisibleScores(
  scores: Partial<ScoreValuesByPeriod>,
  periodKeys: readonly GradingPeriodKey[],
): { total: number | null } {
  let total = 0;
  let hasAny = false;
  for (const key of periodKeys) {
    const val = scores[key];
    if (val !== null && val !== undefined) {
      total += val;
      hasAny = true;
    }
  }
  return { total: hasAny ? Number(total.toFixed(2)) : null };
}

export function formatSimpleScore(value: number | null | undefined): string {
  return value === null || value === undefined ? '-' : String(value);
}

export function formatPeriodScoreCell(
  value: number | null | undefined,
  maxScore: number,
): FormattedScoreCell {
  if (maxScore <= 0) {
    return { text: '-', isBelowHalf: false };
  }
  if (value === null || value === undefined) {
    return { text: `- / ${maxScore}`, isBelowHalf: false };
  }
  return {
    text: `${value} / ${maxScore}`,
    isBelowHalf: value < maxScore / 2,
  };
}

export function formatTotalScoreCell(
  studentScores: Partial<ScoreValuesByPeriod>,
  maxScores: MaxScoresByPeriod,
  activePeriodKeys: readonly GradingPeriodKey[],
): FormattedScoreCell {
  const maxSum = activePeriodKeys.reduce(
    (sum, pk) => sum + (maxScores[pk] ?? 0),
    0,
  );
  if (maxSum <= 0) {
    return { text: '-', isBelowHalf: false };
  }
  const { total } = sumVisibleScores(studentScores, activePeriodKeys);
  if (total === null) {
    return { text: `- / ${maxSum}`, isBelowHalf: false };
  }
  const enteredMaxSum = activePeriodKeys.reduce((sum, pk) => {
    const val = studentScores[pk];
    return val !== null && val !== undefined
      ? sum + (maxScores[pk] ?? 0)
      : sum;
  }, 0);
  return {
    text: `${total} / ${maxSum}`,
    isBelowHalf: enteredMaxSum > 0 && total < enteredMaxSum / 2,
  };
}

export function formatRoomKey(gradeLevel: string, room: string): string {
  return `${gradeLevel}::${room}`;
}

export function parseRoomKey(
  roomKey: string,
): { gradeLevel: string; room: string } | null {
  if (!roomKey) {
    return null;
  }
  const sepIndex = roomKey.indexOf('::');
  if (sepIndex < 0) {
    return null;
  }
  const gradeLevel = roomKey.slice(0, sepIndex);
  const room = roomKey.slice(sepIndex + 2);
  if (!gradeLevel || !room) {
    return null;
  }
  return { gradeLevel, room };
}

export function formatThaiPrintDate(date: Date = new Date()): string {
  return date.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}
