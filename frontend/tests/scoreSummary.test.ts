import { describe, expect, it } from 'vitest';
import {
  formatPeriodScoreCell,
  formatRoomKey,
  formatSimpleScore,
  formatThaiPrintDate,
  formatTotalScoreCell,
  parseRoomKey,
  sumVisibleScores,
} from '../src/utils/scoreSummary.js';

describe('scoreSummary pure formatting and aggregation module', () => {
  it('sums visible scores with 0 preserved, blanks ignored, and decimal precision normalized', () => {
    expect(sumVisibleScores({}, ['pre_midterm', 'midterm'])).toEqual({
      total: null,
    });
    expect(
      sumVisibleScores({ pre_midterm: null, midterm: undefined }, [
        'pre_midterm',
        'midterm',
      ]),
    ).toEqual({ total: null });
    expect(
      sumVisibleScores({ pre_midterm: 0, midterm: null }, [
        'pre_midterm',
        'midterm',
      ]),
    ).toEqual({ total: 0 });
    expect(
      sumVisibleScores({ pre_midterm: 10.1, midterm: 10.2 }, [
        'pre_midterm',
        'midterm',
      ]),
    ).toEqual({ total: 20.3 });
  });

  it('formats simple scores cleanly for Subject Score Report', () => {
    expect(formatSimpleScore(null)).toBe('-');
    expect(formatSimpleScore(undefined)).toBe('-');
    expect(formatSimpleScore(0)).toBe('0');
    expect(formatSimpleScore(18.5)).toBe('18.5');
  });

  it('formats period score cells and detects below-half edge cases accurately', () => {
    expect(formatPeriodScoreCell(null, 0)).toEqual({
      text: '-',
      isBelowHalf: false,
    });
    expect(formatPeriodScoreCell(0, 0)).toEqual({
      text: '-',
      isBelowHalf: false,
    });
    expect(formatPeriodScoreCell(null, 25)).toEqual({
      text: '- / 25',
      isBelowHalf: false,
    });
    expect(formatPeriodScoreCell(undefined, 20)).toEqual({
      text: '- / 20',
      isBelowHalf: false,
    });
    expect(formatPeriodScoreCell(0, 25)).toEqual({
      text: '0 / 25',
      isBelowHalf: true,
    });
    expect(formatPeriodScoreCell(12.4, 25)).toEqual({
      text: '12.4 / 25',
      isBelowHalf: true,
    });
    expect(formatPeriodScoreCell(12.5, 25)).toEqual({
      text: '12.5 / 25',
      isBelowHalf: false,
    });
    expect(formatPeriodScoreCell(25, 25)).toEqual({
      text: '25 / 25',
      isBelowHalf: false,
    });
  });

  it('formats total score cells using enteredMaxSum for partial periods to avoid false below-half highlights', () => {
    const maxScores = {
      pre_midterm: 25,
      midterm: 20,
      post_midterm: 25,
      final: 30,
    };

    // No max score in selected periods
    expect(
      formatTotalScoreCell(
        { midterm: null },
        { ...maxScores, midterm: 0 },
        ['midterm'],
      ),
    ).toEqual({ text: '-', isBelowHalf: false });

    // All periods blank
    expect(
      formatTotalScoreCell(
        { pre_midterm: null, midterm: null },
        maxScores,
        ['pre_midterm', 'midterm'],
      ),
    ).toEqual({ text: '- / 45', isBelowHalf: false });

    // Partial period entered at exact half (12.5/25), midterm blank -> NOT falsely red against 45
    expect(
      formatTotalScoreCell(
        { pre_midterm: 12.5, midterm: null },
        maxScores,
        ['pre_midterm', 'midterm'],
      ),
    ).toEqual({ text: '12.5 / 45', isBelowHalf: false });

    // Partial period entered below half (12/25) -> red
    expect(
      formatTotalScoreCell(
        { pre_midterm: 12, midterm: null },
        maxScores,
        ['pre_midterm', 'midterm'],
      ),
    ).toEqual({ text: '12 / 45', isBelowHalf: true });

    // Partial period entered as 0 -> red
    expect(
      formatTotalScoreCell(
        { pre_midterm: 0, midterm: null },
        maxScores,
        ['pre_midterm', 'midterm'],
      ),
    ).toEqual({ text: '0 / 45', isBelowHalf: true });

    // Both periods entered: 12 + 10.5 = 22.5 out of 45 (exact half -> NOT red)
    expect(
      formatTotalScoreCell(
        { pre_midterm: 12, midterm: 10.5 },
        maxScores,
        ['pre_midterm', 'midterm'],
      ),
    ).toEqual({ text: '22.5 / 45', isBelowHalf: false });
  });

  it('formats and parses room keys safely and formats Thai print date', () => {
    const key = formatRoomKey('ม.1', '1');
    expect(key).toBe('ม.1::1');
    expect(parseRoomKey(key)).toEqual({ gradeLevel: 'ม.1', room: '1' });
    expect(parseRoomKey('')).toBeNull();
    expect(parseRoomKey('invalid')).toBeNull();
    expect(parseRoomKey('ม.1::')).toBeNull();
    expect(parseRoomKey('::1')).toBeNull();

    const dateText = formatThaiPrintDate(new Date('2026-06-15T00:00:00Z'));
    expect(dateText.length).toBeGreaterThan(0);
    expect(dateText).toContain('2569');
  });
});
