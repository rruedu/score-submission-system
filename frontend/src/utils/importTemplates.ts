import {
  createCsvWithBom,
  createXlsxBytes,
  triggerFileDownload,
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

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CSV_MIME = 'text/csv;charset=utf-8';

export function downloadTeacherTemplateXlsx(): void {
  const bytes = createXlsxBytes([
    { name: 'Teachers', rows: TEACHER_IMPORT_TEMPLATE_ROWS },
  ]);
  triggerFileDownload(
    'teacher-import-template.xlsx',
    bytes as BlobPart,
    XLSX_MIME,
  );
}

export function downloadTeacherTemplateCsv(): void {
  const csv = createCsvWithBom(TEACHER_IMPORT_TEMPLATE_ROWS);
  triggerFileDownload('teacher-import-template.csv', csv, CSV_MIME);
}

export function downloadStudentTemplateXlsx(): void {
  const bytes = createXlsxBytes([
    { name: 'Students', rows: STUDENT_IMPORT_TEMPLATE_ROWS },
  ]);
  triggerFileDownload(
    'student-import-template.xlsx',
    bytes as BlobPart,
    XLSX_MIME,
  );
}

export function downloadStudentTemplateCsv(): void {
  const csv = createCsvWithBom(STUDENT_IMPORT_TEMPLATE_ROWS);
  triggerFileDownload('student-import-template.csv', csv, CSV_MIME);
}
