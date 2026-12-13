import {
  AUTH_LIMITS,
  type AccountStatus,
  type StudentStatus,
} from '@shared/index.js';
import {
  downloadCsvFile,
  downloadXlsxWorkbook,
  type ParsedSheetRow,
} from './spreadsheet.js';

export const TEACHER_IMPORT_TEMPLATE_ROWS: readonly (readonly (
  | string
  | number
)[])[] = [
  ['username', 'fullName', 'password'],
  ['teacher01', 'ครูสมศรี ใจดี', 'Teacher1234!'],
  ['teacher02', 'ครูสมชาย รักเรียน', 'Teacher1234!'],
];

export const STUDENT_IMPORT_TEMPLATE_ROWS: readonly (readonly (
  | string
  | number
)[])[] = [
  ['studentCode', 'fullName', 'gradeLevel', 'room', 'seatNumber'],
  ['69001', 'เด็กชายกิตติ เรียนดี', 'ม.1', '1', 1],
  ['69002', 'เด็กหญิงมานี ใจงาม', 'ม.1', '1', 2],
  ['69003', 'เด็กชายปิติ สุขใจ', 'ม.1', '2', 1],
];

export type ImportTemplateKind = 'teachers' | 'students';
export type ImportFileFormat = 'xlsx' | 'csv';

const TEMPLATE_CONFIG: Record<
  ImportTemplateKind,
  {
    sheetName: string;
    fileBaseName: string;
    rows: readonly (readonly (string | number)[])[];
  }
> = {
  teachers: {
    sheetName: 'Teachers',
    fileBaseName: 'teacher-import-template',
    rows: TEACHER_IMPORT_TEMPLATE_ROWS,
  },
  students: {
    sheetName: 'Students',
    fileBaseName: 'student-import-template',
    rows: STUDENT_IMPORT_TEMPLATE_ROWS,
  },
};

export function downloadImportTemplate(
  kind: ImportTemplateKind,
  format: ImportFileFormat,
): void {
  const config = TEMPLATE_CONFIG[kind];
  if (format === 'xlsx') {
    downloadXlsxWorkbook(`${config.fileBaseName}.xlsx`, [
      { name: config.sheetName, rows: config.rows },
    ]);
    return;
  }
  downloadCsvFile(`${config.fileBaseName}.csv`, config.rows);
}

export interface BulkImportPreviewRowBase {
  rowNumber: number;
  error: string | null;
}

export interface ParsedTeacherPreviewRow extends BulkImportPreviewRowBase {
  username: string;
  fullName: string;
  password: string;
  status: AccountStatus;
}

export function validateTeacherImportRows(
  rows: readonly ParsedSheetRow[],
  existingUsernames: ReadonlySet<string>,
): ParsedTeacherPreviewRow[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    const username = (
      row.cells.username ??
      row.cells['ชื่อผู้ใช้'] ??
      ''
    ).trim();
    const fullName = (
      row.cells.fullName ??
      row.cells.full_name ??
      row.cells['ชื่อ-นามสกุล'] ??
      ''
    ).trim();
    const password = row.cells.password ?? row.cells['รหัสผ่าน'] ?? '';
    const rawStatus = (row.cells.status ?? '').toLowerCase();
    const status: AccountStatus =
      rawStatus === 'disabled' ? 'disabled' : 'active';

    let error: string | null = null;
    if (!username || !fullName) {
      error = 'ข้อมูลชื่อผู้ใช้หรือชื่อ-นามสกุลไม่ครบ';
    } else if (password.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
      error = `รหัสผ่านต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`;
    } else if (existingUsernames.has(username)) {
      error = `ชื่อผู้ใช้ "${username}" ซ้ำกับบัญชีที่มีอยู่`;
    } else if (seen.has(username)) {
      error = `ชื่อผู้ใช้ "${username}" ซ้ำกันในไฟล์`;
    }
    seen.add(username);

    return {
      rowNumber: row.rowNumber,
      username,
      fullName,
      password,
      status,
      error,
    };
  });
}

export interface ParsedStudentPreviewRow extends BulkImportPreviewRowBase {
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
  status: StudentStatus;
}

export function validateStudentImportRows(
  rows: readonly ParsedSheetRow[],
  existingCodes: ReadonlySet<string>,
): ParsedStudentPreviewRow[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    const studentCode = (
      row.cells.studentCode ??
      row.cells['รหัสนักเรียน'] ??
      ''
    ).trim();
    const fullName = (
      row.cells.fullName ??
      row.cells['ชื่อ-นามสกุล'] ??
      ''
    ).trim();
    const gradeLevel = (
      row.cells.gradeLevel ??
      row.cells['ระดับชั้น'] ??
      ''
    ).trim();
    const room = (row.cells.room ?? row.cells['ห้อง'] ?? '').trim();
    const seatRaw = row.cells.seatNumber ?? row.cells['เลขที่'] ?? '0';
    const seat = Number(seatRaw);
    const rawStatus = (row.cells.status ?? '').toLowerCase();
    const status: StudentStatus =
      rawStatus === 'withdrawn' ? 'withdrawn' : 'active';

    let error: string | null = null;
    if (!studentCode || !fullName || !gradeLevel || !room) {
      error = 'ข้อมูลรหัส/ชื่อ/ชั้น/ห้องไม่ครบถ้วน';
    } else if (!Number.isFinite(seat) || seat < 0) {
      error = 'เลขที่ไม่ถูกต้อง';
    } else if (existingCodes.has(studentCode)) {
      error = `รหัสนักเรียน "${studentCode}" ซ้ำในภาคเรียนนี้`;
    } else if (seen.has(studentCode)) {
      error = `รหัสนักเรียน "${studentCode}" ซ้ำกันในไฟล์`;
    }
    seen.add(studentCode);

    return {
      rowNumber: row.rowNumber,
      studentCode,
      fullName,
      gradeLevel,
      room,
      seatNumber: Number.isFinite(seat) ? seat : 0,
      status,
      error,
    };
  });
}
