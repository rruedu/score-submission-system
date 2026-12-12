import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type GradingPeriodKey,
  type ScoreCellUpdate,
  type TeachingAssignmentDetail,
} from '@shared/index.js';
import {
  createCsvWithBom,
  createXlsxBytes,
  parseSpreadsheetMatrix,
  triggerFileDownload,
} from './spreadsheet.js';

export function buildScoreFormRows(
  detail: TeachingAssignmentDetail,
): (string | number)[][] {
  const { assignment, term, students } = detail;
  const visible = assignment.visiblePeriods;

  const metaRow: (string | number)[] = [
    `รหัสวิชา: ${assignment.subjectCode}`,
    `ชื่อวิชา: ${assignment.subjectName}`,
    `ห้อง: ${assignment.gradeLevel}/${assignment.room}`,
    `ภาคเรียน: ${term.displayLabel}`,
  ];

  const headerRow: string[] = [
    'student_code',
    'seat_number',
    'full_name',
    ...visible.map((period) => {
      const label = GRADING_PERIOD_LABELS[period.periodKey];
      const lockNote = period.status === 'locked' ? ' - อ่านอย่างเดียว' : '';
      return `${period.periodKey} (${label} เต็ม ${period.maxScore}${lockNote})`;
    }),
  ];

  const studentRows = students.map((student) => [
    student.studentCode,
    student.seatNumber,
    student.fullName,
    ...visible.map((period) => {
      const val = student.scores[period.periodKey];
      return val === null || val === undefined ? '' : val;
    }),
  ]);

  return [metaRow, [], headerRow, ...studentRows];
}

export function downloadScoreFormXlsx(detail: TeachingAssignmentDetail): void {
  const rows = buildScoreFormRows(detail);
  const bytes = createXlsxBytes([{ name: 'ScoreForm', rows }]);
  const safeCode = detail.assignment.subjectCode.replace(/[^\w\u0E00-\u0E7F-]/g, '_');
  triggerFileDownload(
    `score-form-${safeCode}-${detail.assignment.gradeLevel}-${detail.assignment.room}.xlsx`,
    bytes as BlobPart,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}

export function downloadScoreFormCsv(detail: TeachingAssignmentDetail): void {
  const rows = buildScoreFormRows(detail);
  const csv = createCsvWithBom(rows);
  const safeCode = detail.assignment.subjectCode.replace(/[^\w\u0E00-\u0E7F-]/g, '_');
  triggerFileDownload(
    `score-form-${safeCode}-${detail.assignment.gradeLevel}-${detail.assignment.room}.csv`,
    csv,
    'text/csv;charset=utf-8',
  );
}

export interface ScoreFormDiffPreviewRow {
  rowNumber: number;
  studentCode: string;
  studentName: string;
  changes: {
    periodKey: GradingPeriodKey;
    before: number | null;
    after: number | null;
  }[];
  errors: string[];
}

export interface ParsedScoreFormPreview {
  rows: ScoreFormDiffPreviewRow[];
  hasErrors: boolean;
}

function matchPeriodKeyFromHeader(header: string): GradingPeriodKey | null {
  const normalized = header.trim().toLowerCase();
  for (const key of GRADING_PERIOD_ORDER) {
    if (
      normalized === key ||
      normalized.startsWith(`${key} `) ||
      normalized.startsWith(`${key}(`)
    ) {
      return key;
    }
    const thaiLabel = GRADING_PERIOD_LABELS[key];
    if (normalized === thaiLabel || normalized.includes(`(${thaiLabel}`)) {
      return key;
    }
  }
  return null;
}

export async function parseScoreFormFile(
  file: File,
  detail: TeachingAssignmentDetail,
  clearBlankCells: boolean,
): Promise<ParsedScoreFormPreview> {
  const matrix = await parseSpreadsheetMatrix(file);
  const headerIdx = matrix.findIndex((row) =>
    row.some(
      (cell) =>
        cell.toLowerCase() === 'student_code' || cell === 'รหัสนักเรียน',
    ),
  );
  if (headerIdx === -1) {
    return {
      rows: [
        {
          rowNumber: 1,
          studentCode: '',
          studentName: '',
          changes: [],
          errors: ['ไม่พบคอลัมน์ student_code หรือ รหัสนักเรียน ในไฟล์'],
        },
      ],
      hasErrors: true,
    };
  }

  const headers = matrix[headerIdx] ?? [];
  const codeCol = headers.findIndex(
    (h) => h.toLowerCase() === 'student_code' || h === 'รหัสนักเรียน',
  );

  const openPeriodByCol = new Map<number, { periodKey: GradingPeriodKey; maxScore: number }>();
  const openPeriodSet = new Map(
    detail.assignment.visiblePeriods
      .filter((p) => p.status === 'open')
      .map((p) => [p.periodKey, p.maxScore]),
  );

  headers.forEach((h, colIdx) => {
    const key = matchPeriodKeyFromHeader(h);
    if (key && openPeriodSet.has(key)) {
      openPeriodByCol.set(colIdx, {
        periodKey: key,
        maxScore: openPeriodSet.get(key)!,
      });
    }
  });

  const studentByCode = new Map(
    detail.students.map((s) => [s.studentCode, s]),
  );

  const previewRows: ScoreFormDiffPreviewRow[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r += 1) {
    const rawRow = matrix[r] ?? [];
    if (rawRow.every((c) => c === '')) {
      continue;
    }
    const studentCode = (rawRow[codeCol] ?? '').trim();
    const student = studentByCode.get(studentCode);
    const errors: string[] = [];
    const changes: ScoreFormDiffPreviewRow['changes'] = [];

    if (!student) {
      errors.push(`ไม่พบรหัสนักเรียน "${studentCode}" ในรายวิชาที่สอนนี้`);
      previewRows.push({
        rowNumber: r + 1,
        studentCode,
        studentName: '',
        changes,
        errors,
      });
      continue;
    }

    for (const [colIdx, periodMeta] of openPeriodByCol.entries()) {
      const rawCell = (rawRow[colIdx] ?? '').trim();
      const before = student.scores[periodMeta.periodKey] ?? null;

      if (rawCell === '') {
        if (clearBlankCells && before !== null) {
          changes.push({
            periodKey: periodMeta.periodKey,
            before,
            after: null,
          });
        }
        continue;
      }

      const num = Number(rawCell);
      if (!Number.isFinite(num) || Number.isNaN(num)) {
        errors.push(
          `${GRADING_PERIOD_LABELS[periodMeta.periodKey]}: ค่า "${rawCell}" ไม่ใช่ตัวเลข`,
        );
        continue;
      }
      if (num < 0 || num > periodMeta.maxScore) {
        errors.push(
          `${GRADING_PERIOD_LABELS[periodMeta.periodKey]}: ต้องอยู่ระหว่าง 0 ถึง ${periodMeta.maxScore}`,
        );
        continue;
      }
      if (before !== num) {
        changes.push({
          periodKey: periodMeta.periodKey,
          before,
          after: num,
        });
      }
    }

    previewRows.push({
      rowNumber: r + 1,
      studentCode,
      studentName: student.fullName,
      changes,
      errors,
    });
  }

  return {
    rows: previewRows,
    hasErrors: previewRows.some((r) => r.errors.length > 0),
  };
}

export function buildBatchUpdatesFromPreview(
  preview: ParsedScoreFormPreview,
  detail: TeachingAssignmentDetail,
): ScoreCellUpdate[] {
  const studentByCode = new Map(
    detail.students.map((s) => [s.studentCode, s]),
  );
  const updates: ScoreCellUpdate[] = [];
  for (const row of preview.rows) {
    const student = studentByCode.get(row.studentCode);
    if (!student) {
      continue;
    }
    for (const change of row.changes) {
      updates.push({
        studentId: student.studentId,
        periodKey: change.periodKey,
        value: change.after,
      });
    }
  }
  return updates;
}
