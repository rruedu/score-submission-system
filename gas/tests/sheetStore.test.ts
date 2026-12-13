import { afterEach, describe, expect, it } from 'vitest';
import { createGasSheetStore } from '../src/gasAdapters.js';
import {
  createInMemorySheetStore,
  SHEET_HEADERS,
  type SheetName,
} from '../src/sheetStore.js';

interface FakeSheetStats {
  setValuesCalls: number;
  clearContentCalls: number;
  getValuesCalls: number;
}

function createFakeGasEnvironment() {
  const sheets = new Map<
    string,
    {
      name: string;
      grid: string[][];
      stats: FakeSheetStats;
    }
  >();

  const makeSheet = (name: string) => {
    const state = {
      name,
      grid: [] as string[][],
      stats: { setValuesCalls: 0, clearContentCalls: 0, getValuesCalls: 0 },
    };
    sheets.set(name, state);
    return state;
  };

  const wrapSheet = (state: ReturnType<typeof makeSheet>) => ({
    getName: () => state.name,
    getLastRow: () => state.grid.length,
    getLastColumn: () =>
      state.grid.reduce((max, row) => Math.max(max, row.length), 0),
    getRange: (row: number, col: number, numRows: number, numCols: number) => ({
      getValues: () => {
        state.stats.getValuesCalls += 1;
        const result: string[][] = [];
        for (let r = 0; r < numRows; r += 1) {
          const sourceRow = state.grid[row - 1 + r] ?? [];
          const slice: string[] = [];
          for (let c = 0; c < numCols; c += 1) {
            slice.push(sourceRow[col - 1 + c] ?? '');
          }
          result.push(slice);
        }
        return result;
      },
      setNumberFormat: () => undefined,
      setValues: (matrix: string[][]) => {
        state.stats.setValuesCalls += 1;
        for (let r = 0; r < matrix.length; r += 1) {
          const targetIdx = row - 1 + r;
          while (state.grid.length <= targetIdx) {
            state.grid.push([]);
          }
          const targetRow = state.grid[targetIdx]!;
          for (let c = 0; c < matrix[r]!.length; c += 1) {
            targetRow[col - 1 + c] = matrix[r]![c] ?? '';
          }
        }
      },
      clearContent: () => {
        state.stats.clearContentCalls += 1;
        state.grid.splice(row - 1, numRows);
      },
    }),
  });

  const spreadsheet = {
    getSheetByName: (name: string) => {
      const state = sheets.get(name);
      return state ? wrapSheet(state) : null;
    },
    insertSheet: (name: string) => wrapSheet(makeSheet(name)),
    getSheets: () => [...sheets.values()].map(wrapSheet),
  };

  const g = globalThis as Record<string, unknown>;
  const prevSpreadsheetApp = g.SpreadsheetApp;
  const prevLockService = g.LockService;

  g.SpreadsheetApp = {
    openById: () => spreadsheet,
    getActiveSpreadsheet: () => spreadsheet,
  };
  g.LockService = {
    getScriptLock: () => ({
      waitLock: () => undefined,
      releaseLock: () => undefined,
    }),
  };

  return {
    getStats: (name: SheetName): FakeSheetStats => {
      const state = sheets.get(name);
      if (!state) {
        throw new Error(`Missing fake sheet ${name}`);
      }
      return state.stats;
    },
    restore: () => {
      g.SpreadsheetApp = prevSpreadsheetApp;
      g.LockService = prevLockService;
    },
  };
}

describe('Deepened SheetStore contract (in-memory & GAS adapter)', () => {
  let restoreGas: (() => void) | null = null;

  afterEach(() => {
    restoreGas?.();
    restoreGas = null;
  });

  it('returns empty rows from getRowsOrEmpty without throwing when a lazy sheet does not exist yet', () => {
    const mem = createInMemorySheetStore();
    expect(mem.getRowsOrEmpty('Settings')).toEqual([]);
    expect(mem.getRowsOrEmpty('TeacherSignatures')).toEqual([]);

    const env = createFakeGasEnvironment();
    restoreGas = env.restore;
    const gas = createGasSheetStore('fake-id');
    expect(gas.getRowsOrEmpty('Settings')).toEqual([]);
    expect(gas.getRowsOrEmpty('TeacherSignatures')).toEqual([]);
  });

  it('batches insert, update, and mixed upsertRows into a single GAS sheet write with composite keys and custom merge', () => {
    const env = createFakeGasEnvironment();
    restoreGas = env.restore;

    const stores = [
      { label: 'inMemory', store: createInMemorySheetStore(), isGas: false },
      { label: 'gas', store: createGasSheetStore('fake-id'), isGas: true },
    ];

    for (const { store, isGas } of stores) {
      // 1. Auto-ensures lazy sheet and inserts 4 settings in 1 write
      store.upsertRows('Settings', ['key'], [
        { key: 'school_name', value: 'โรงเรียน ก', updated_at: 't1' },
        { key: 'logo_data_url', value: '', updated_at: 't1' },
        { key: 'director_name', value: 'ผอ. ก', updated_at: 't1' },
        { key: 'director_title', value: 'ผู้อำนวยการ', updated_at: 't1' },
      ]);

      expect(store.getRowsOrEmpty('Settings')).toHaveLength(4);
      if (isGas) {
        // 1 header write + 1 batch data append write; 0 clearContent
        expect(env.getStats('Settings').setValuesCalls).toBe(2);
        expect(env.getStats('Settings').clearContentCalls).toBe(0);
      }

      // 2. Mixed update + new key in one upsertRows call -> 1 single rewrite
      store.upsertRows('Settings', ['key'], [
        { key: 'school_name', value: 'โรงเรียน ข', updated_at: 't2' },
        { key: 'director_signature_data_url', value: 'data:image/png;base64,AAA', updated_at: 't2' },
      ]);

      const settings = store.getRows('Settings');
      expect(settings).toHaveLength(5);
      expect(settings.find((r) => r.key === 'school_name')?.value).toBe('โรงเรียน ข');
      expect(
        settings.find((r) => r.key === 'director_signature_data_url')?.value,
      ).toBe('data:image/png;base64,AAA');

      if (isGas) {
        // Only 1 additional setValues call (rewrite combined existing+new)
        expect(env.getStats('Settings').setValuesCalls).toBe(3);
        expect(env.getStats('Settings').clearContentCalls).toBe(1);
      }

      // 3. Composite key + custom merge preserves untouched columns & original score_id
      store.ensureSheet('Scores', SHEET_HEADERS.Scores);
      store.upsertRows(
        'Scores',
        ['assignment_id', 'student_id'],
        [
          {
            score_id: 'sc-1',
            assignment_id: 'a-1',
            student_id: 'st-1',
            pre_midterm: '20',
            updated_at: 't1',
            updated_by: 'u-1',
          },
        ],
      );

      const writesBeforeScoreUpsert = isGas
        ? env.getStats('Scores').setValuesCalls
        : 0;

      store.upsertRows(
        'Scores',
        ['assignment_id', 'student_id'],
        [
          {
            score_id: 'sc-new-unused',
            assignment_id: 'a-1',
            student_id: 'st-1',
            midterm: '18',
            updated_at: 't2',
            updated_by: 'u-1',
          },
          {
            score_id: 'sc-2',
            assignment_id: 'a-1',
            student_id: 'st-2',
            midterm: '15',
            updated_at: 't2',
            updated_by: 'u-1',
          },
        ],
        {
          merge: (existing, incoming) => ({
            ...existing,
            ...incoming,
            score_id: existing.score_id || incoming.score_id || '',
          }),
        },
      );

      const scores = store.getRows('Scores');
      expect(scores).toHaveLength(2);
      expect(scores[0]).toMatchObject({
        score_id: 'sc-1',
        assignment_id: 'a-1',
        student_id: 'st-1',
        pre_midterm: '20',
        midterm: '18',
        post_midterm: '',
        final: '',
      });
      expect(scores[1]).toMatchObject({
        score_id: 'sc-2',
        assignment_id: 'a-1',
        student_id: 'st-2',
        pre_midterm: '',
        midterm: '15',
      });
      if (isGas) {
        expect(env.getStats('Scores').setValuesCalls - writesBeforeScoreUpsert).toBe(1);
      }
    }
  });

  it('appends missing schema columns when ensureSheet or upsertRows runs on a legacy sheet', () => {
    const env = createFakeGasEnvironment();
    restoreGas = env.restore;

    const legacyHeaders = ['term_id', 'period_key', 'status', 'updated_at'] as const;
    const upgradedHeaders = [
      'term_id',
      'period_key',
      'status',
      'updated_at',
      'student_released',
    ] as const;

    const stores = [
      { label: 'inMemory', store: createInMemorySheetStore() },
      { label: 'gas', store: createGasSheetStore('fake-id') },
    ];

    for (const { store } of stores) {
      store.ensureSheet('PeriodControls', legacyHeaders);
      store.appendRows('PeriodControls', [
        {
          term_id: 'term-1',
          period_key: 'pre_midterm',
          status: 'open',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ]);

      // Legacy row has no student_released value yet
      expect(store.getRows('PeriodControls')[0]?.student_released ?? '').toBe('');

      // Calling ensureSheet with upgraded headers appends the new column without losing existing data
      store.ensureSheet('PeriodControls', upgradedHeaders);
      store.upsertRows('PeriodControls', ['term_id', 'period_key'], [
        {
          term_id: 'term-1',
          period_key: 'pre_midterm',
          student_released: 'true',
          updated_at: '2026-01-02T00:00:00Z',
        },
      ]);

      const rows = store.getRows('PeriodControls');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual({
        term_id: 'term-1',
        period_key: 'pre_midterm',
        status: 'open',
        updated_at: '2026-01-02T00:00:00Z',
        student_released: 'true',
      });
    }
  });
});
