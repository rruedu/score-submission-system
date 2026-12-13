export type SheetName =
  | 'Users'
  | 'Terms'
  | 'PeriodControls'
  | 'Students'
  | 'TeachingAssignments'
  | 'Scores'
  | 'Sessions'
  | 'AuditLogs'
  | 'Settings'
  | 'TeacherSignatures'
  | 'RoomAdvisors'
  | 'StudentAccounts';

export type SheetRow = Record<string, string>;

export const SHEET_HEADERS: Record<SheetName, readonly string[]> = {
  Users: [
    'user_id',
    'username',
    'salt',
    'password_hash',
    'full_name',
    'role',
    'status',
    'created_at',
    'updated_at',
  ],
  Terms: [
    'term_id',
    'academic_year',
    'term_number',
    'display_label',
    'is_active',
    'created_at',
  ],
  PeriodControls: [
    'term_id',
    'period_key',
    'status',
    'updated_at',
    'student_released',
  ],
  Students: [
    'student_id',
    'term_id',
    'student_code',
    'full_name',
    'grade_level',
    'room',
    'seat_number',
    'status',
    'created_at',
    'updated_at',
  ],
  TeachingAssignments: [
    'assignment_id',
    'term_id',
    'teacher_id',
    'grade_level',
    'room',
    'subject_code',
    'subject_name',
    'max_pre_midterm',
    'max_midterm',
    'max_post_midterm',
    'max_final',
    'override_unlock_json',
    'submission_status_json',
    'submitted_at_json',
    'enrolled_student_ids_json',
    'created_at',
    'updated_at',
  ],
  Scores: [
    'score_id',
    'assignment_id',
    'student_id',
    'pre_midterm',
    'midterm',
    'post_midterm',
    'final',
    'updated_at',
    'updated_by',
  ],
  Sessions: [
    'token_hash',
    'user_id',
    'expires_at',
    'created_at',
  ],
  AuditLogs: [
    'log_id',
    'actor_user_id',
    'action_type',
    'target_entity_id',
    'summary_json',
    'created_at',
  ],
  Settings: ['key', 'value', 'updated_at'],
  TeacherSignatures: ['user_id', 'signature_data_url', 'updated_at'],
  RoomAdvisors: [
    'term_id',
    'grade_level',
    'room',
    'advisor1_teacher_id',
    'advisor1_name',
    'advisor2_teacher_id',
    'advisor2_name',
    'updated_at',
    'updated_by',
  ],
  StudentAccounts: [
    'student_code',
    'salt',
    'password_hash',
    'must_change_password',
    'password_updated_at',
    'updated_at',
    'updated_by',
  ],
};

/** Sheets initialized eagerly by setupWorkbook; StudentAccounts is created lazily on first password write. */
export const INITIAL_WORKBOOK_SHEETS: readonly SheetName[] = [
  'Users',
  'Terms',
  'PeriodControls',
  'Students',
  'TeachingAssignments',
  'Scores',
  'Sessions',
  'AuditLogs',
  'Settings',
  'TeacherSignatures',
  'RoomAdvisors',
];

export interface UpsertRowsOptions {
  merge?: (existing: SheetRow, incoming: SheetRow) => SheetRow;
}

export interface SheetStore {
  withLock<T>(fn: () => T): T;
  ensureSheet(name: SheetName, headers: readonly string[]): void;
  listSheets(): SheetName[];
  getRows(name: SheetName): SheetRow[];
  getRowsOrEmpty(name: SheetName): SheetRow[];
  appendRows(name: SheetName, rows: readonly SheetRow[]): void;
  updateRows(
    name: SheetName,
    predicate: (row: SheetRow) => boolean,
    updater: (row: SheetRow) => SheetRow,
  ): number;
  upsertRows(
    name: SheetName,
    keyFields: readonly string[],
    entries: readonly SheetRow[],
    options?: UpsertRowsOptions,
  ): void;
  deleteRows(name: SheetName, predicate: (row: SheetRow) => boolean): number;
}

export function findMissingHeaders(
  existingHeaders: readonly string[],
  requiredHeaders: readonly string[],
): string[] {
  return requiredHeaders.filter((header) => !existingHeaders.includes(header));
}

export function backfillMissingRowColumns(
  rows: SheetRow[],
  missingColumns: readonly string[],
): void {
  for (const row of rows) {
    for (const col of missingColumns) {
      if (!(col in row)) {
        row[col] = '';
      }
    }
  }
}

export function normalizeSheetRow(
  headers: readonly string[],
  row: SheetRow,
): SheetRow {
  const normalized: SheetRow = {};
  for (const header of headers) {
    normalized[header] = row[header] ?? '';
  }
  return normalized;
}

export function applyUpsertRows(
  headers: readonly string[],
  existingRows: readonly SheetRow[],
  keyFields: readonly string[],
  entries: readonly SheetRow[],
  options?: UpsertRowsOptions,
): {
  nextRows: SheetRow[];
  updatedCount: number;
  insertedRows: SheetRow[];
} {
  const merge =
    options?.merge ??
    ((existing: SheetRow, incoming: SheetRow): SheetRow => ({
      ...existing,
      ...incoming,
    }));
  const makeKey = (row: SheetRow): string =>
    JSON.stringify(keyFields.map((field) => row[field] ?? ''));

  const incomingByKey = new Map<string, SheetRow>();
  const orderedKeys: string[] = [];
  for (const entry of entries) {
    const key = makeKey(entry);
    const prev = incomingByKey.get(key);
    if (prev) {
      incomingByKey.set(key, merge(prev, entry));
    } else {
      incomingByKey.set(key, entry);
      orderedKeys.push(key);
    }
  }

  const matchedKeys = new Set<string>();
  let updatedCount = 0;
  const updatedExisting = existingRows.map((row) => {
    const key = makeKey(row);
    const incoming = incomingByKey.get(key);
    if (!incoming) {
      return row;
    }
    matchedKeys.add(key);
    updatedCount += 1;
    return normalizeSheetRow(headers, merge({ ...row }, incoming));
  });

  const insertedRows: SheetRow[] = [];
  for (const key of orderedKeys) {
    if (matchedKeys.has(key)) {
      continue;
    }
    insertedRows.push(normalizeSheetRow(headers, incomingByKey.get(key)!));
  }

  return {
    nextRows: [...updatedExisting, ...insertedRows],
    updatedCount,
    insertedRows,
  };
}

export function createInMemorySheetStore(): SheetStore {
  const sheets = new Map<SheetName, { headers: string[]; rows: SheetRow[] }>();

  const requireSheet = (name: SheetName) => {
    const sheet = sheets.get(name);
    if (!sheet) {
      throw new Error(`Sheet "${name}" has not been initialized.`);
    }
    return sheet;
  };

  const store: SheetStore = {
    withLock<T>(fn: () => T): T {
      return fn();
    },
    ensureSheet(name, headers) {
      const existing = sheets.get(name);
      if (!existing) {
        sheets.set(name, { headers: [...headers], rows: [] });
        return;
      }
      const missing = findMissingHeaders(existing.headers, headers);
      if (missing.length > 0) {
        existing.headers.push(...missing);
        backfillMissingRowColumns(existing.rows, missing);
      }
    },
    listSheets() {
      return [...sheets.keys()];
    },
    getRows(name) {
      const sheet = requireSheet(name);
      return sheet.rows.map((row) => ({ ...row }));
    },
    getRowsOrEmpty(name) {
      const sheet = sheets.get(name);
      if (!sheet) {
        return [];
      }
      return sheet.rows.map((row) => ({ ...row }));
    },
    appendRows(name, rows) {
      const sheet = requireSheet(name);
      for (const row of rows) {
        sheet.rows.push(normalizeSheetRow(sheet.headers, row));
      }
    },
    updateRows(name, predicate, updater) {
      const sheet = requireSheet(name);
      let updatedCount = 0;
      sheet.rows = sheet.rows.map((row) => {
        if (!predicate({ ...row })) {
          return row;
        }
        updatedCount += 1;
        return normalizeSheetRow(sheet.headers, updater({ ...row }));
      });
      return updatedCount;
    },
    upsertRows(name, keyFields, entries, options) {
      if (entries.length === 0) {
        return;
      }
      store.ensureSheet(name, SHEET_HEADERS[name]);
      const sheet = requireSheet(name);
      const { nextRows } = applyUpsertRows(
        sheet.headers,
        sheet.rows,
        keyFields,
        entries,
        options,
      );
      sheet.rows = nextRows;
    },
    deleteRows(name, predicate) {
      const sheet = requireSheet(name);
      const before = sheet.rows.length;
      sheet.rows = sheet.rows.filter((row) => !predicate({ ...row }));
      return before - sheet.rows.length;
    },
  };

  return store;
}
