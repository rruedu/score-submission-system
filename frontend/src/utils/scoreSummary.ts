import type { GradingPeriodKey, ScoreValuesByPeriod } from '@shared/index.js';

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
