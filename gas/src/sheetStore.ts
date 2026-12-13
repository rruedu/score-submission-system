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
  | 'TeacherSignatures';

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
};

export interface SheetStore {
  withLock<T>(fn: () => T): T;
  ensureSheet(name: SheetName, headers: readonly string[]): void;
  listSheets(): SheetName[];
  getRows(name: SheetName): SheetRow[];
  appendRows(name: SheetName, rows: readonly SheetRow[]): void;
  updateRows(
    name: SheetName,
    predicate: (row: SheetRow) => boolean,
    updater: (row: SheetRow) => SheetRow,
  ): number;
  deleteRows(name: SheetName, predicate: (row: SheetRow) => boolean): number;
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

  const normalizeRow = (headers: readonly string[], row: SheetRow): SheetRow => {
    const normalized: SheetRow = {};
    for (const header of headers) {
      normalized[header] = row[header] ?? '';
    }
    return normalized;
  };

  return {
    withLock<T>(fn: () => T): T {
      return fn();
    },
    ensureSheet(name, headers) {
      if (!sheets.has(name)) {
        sheets.set(name, { headers: [...headers], rows: [] });
      }
    },
    listSheets() {
      return [...sheets.keys()];
    },
    getRows(name) {
      const sheet = requireSheet(name);
      return sheet.rows.map((row) => ({ ...row }));
    },
    appendRows(name, rows) {
      const sheet = requireSheet(name);
      for (const row of rows) {
        sheet.rows.push(normalizeRow(sheet.headers, row));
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
        return normalizeRow(sheet.headers, updater({ ...row }));
      });
      return updatedCount;
    },
    deleteRows(name, predicate) {
      const sheet = requireSheet(name);
      const before = sheet.rows.length;
      sheet.rows = sheet.rows.filter((row) => !predicate({ ...row }));
      return before - sheet.rows.length;
    },
  };
}
