import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type ConsolidatedExportData,
  type TeachingAssignmentDetail,
} from '@shared/index.js';
import { sumVisibleScores } from './scoreSummary.js';
import {
  downloadXlsxWorkbook,
  sanitizeFilenameSegment,
} from './spreadsheet.js';

export interface ExportSheetDef {
  name: string;
  rows: (string | number)[][];
}

export function buildSingleAssignmentExportRows(
  detail: TeachingAssignmentDetail,
): (string | number)[][] {
  const { assignment, students } = detail;
  const header: (string | number)[] = [
    'เลขที่',
    'รหัสนักเรียน',
    'ชื่อ-นามสกุล',
    ...GRADING_PERIOD_ORDER.map(
      (k) => `${GRADING_PERIOD_LABELS[k]} (${assignment.maxScores[k]})`,
    ),
    'รวม (100)',
  ];

  const rows = students.map((st) => {
    const periodVals = GRADING_PERIOD_ORDER.map((k) => {
      const val = st.scores[k];
      return val !== null && val !== undefined ? val : '';
    });
    const { total } = sumVisibleScores(st.scores, GRADING_PERIOD_ORDER);
    return [
      st.seatNumber,
      st.studentCode,
      st.fullName,
      ...periodVals,
      total ?? '',
    ];
  });

  return [header, ...rows];
}

export function buildConsolidatedExportSheets(
  data: ConsolidatedExportData,
): ExportSheetDef[] {
  const summaryRows: (string | number)[][] = [
    [
      'รหัสวิชา',
      'ชื่อวิชา',
      'ครูผู้สอน',
      'รหัสนักเรียน',
      'ชื่อ-นามสกุล',
      ...GRADING_PERIOD_ORDER.map((k) => GRADING_PERIOD_LABELS[k]),
      'ผลคะแนนรวม',
    ],
  ];

  const perSubjectSheets: ExportSheetDef[] = [];
  for (const detail of data.assignments) {
    for (const st of detail.students) {
      const periodVals = GRADING_PERIOD_ORDER.map((k) => {
        const val = st.scores[k];
        return val !== null && val !== undefined ? val : '';
      });
      const { total } = sumVisibleScores(st.scores, GRADING_PERIOD_ORDER);
      summaryRows.push([
        detail.assignment.subjectCode,
        detail.assignment.subjectName,
        detail.assignment.teacherName,
        st.studentCode,
        st.fullName,
        ...periodVals,
        total ?? '',
      ]);
    }

    perSubjectSheets.push({
      name: detail.assignment.subjectCode.slice(0, 31) || 'TeachingAssignment',
      rows: buildSingleAssignmentExportRows(detail),
    });
  }

  return [{ name: 'สรุปรวมทั้งห้อง', rows: summaryRows }, ...perSubjectSheets];
}

export function downloadSingleAssignmentXlsx(
  detail: TeachingAssignmentDetail,
): void {
  const safeCode = sanitizeFilenameSegment(detail.assignment.subjectCode);
  downloadXlsxWorkbook(
    `export-${safeCode}-${detail.assignment.gradeLevel}-${detail.assignment.room}.xlsx`,
    [
      {
        name: detail.assignment.subjectCode.slice(0, 31) || 'Scores',
        rows: buildSingleAssignmentExportRows(detail),
      },
    ],
  );
}

export function downloadConsolidatedXlsx(data: ConsolidatedExportData): void {
  downloadXlsxWorkbook(
    `export-consolidated-${data.gradeLevel}-${data.room}.xlsx`,
    buildConsolidatedExportSheets(data),
  );
}
