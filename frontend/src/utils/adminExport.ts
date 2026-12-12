import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type ConsolidatedExportData,
  type TeachingAssignmentDetail,
} from '@shared/index.js';
import { createXlsxBytes, triggerFileDownload } from './spreadsheet.js';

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
    let total = 0;
    let hasAny = false;
    const periodVals = GRADING_PERIOD_ORDER.map((k) => {
      const val = st.scores[k];
      if (val !== null && val !== undefined) {
        total += val;
        hasAny = true;
        return val;
      }
      return '';
    });
    return [
      st.seatNumber,
      st.studentCode,
      st.fullName,
      ...periodVals,
      hasAny ? Number(total.toFixed(2)) : '',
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
      'คะแนนรวม',
    ],
  ];

  const perSubjectSheets: ExportSheetDef[] = [];
  for (const detail of data.assignments) {
    for (const st of detail.students) {
      let total = 0;
      let hasAny = false;
      const periodVals = GRADING_PERIOD_ORDER.map((k) => {
        const val = st.scores[k];
        if (val !== null && val !== undefined) {
          total += val;
          hasAny = true;
          return val;
        }
        return '';
      });
      summaryRows.push([
        detail.assignment.subjectCode,
        detail.assignment.subjectName,
        detail.assignment.teacherName,
        st.studentCode,
        st.fullName,
        ...periodVals,
        hasAny ? Number(total.toFixed(2)) : '',
      ]);
    }

    perSubjectSheets.push({
      name: detail.assignment.subjectCode.slice(0, 31) || 'Subject',
      rows: buildSingleAssignmentExportRows(detail),
    });
  }

  return [{ name: 'สรุปรวมทั้งห้อง', rows: summaryRows }, ...perSubjectSheets];
}

export function downloadSingleAssignmentXlsx(
  detail: TeachingAssignmentDetail,
): void {
  const bytes = createXlsxBytes([
    {
      name: detail.assignment.subjectCode.slice(0, 31) || 'Scores',
      rows: buildSingleAssignmentExportRows(detail),
    },
  ]);
  const safeCode = detail.assignment.subjectCode.replace(/[^\w\u0E00-\u0E7F-]/g, '_');
  triggerFileDownload(
    `export-${safeCode}-${detail.assignment.gradeLevel}-${detail.assignment.room}.xlsx`,
    bytes as BlobPart,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}

export function downloadConsolidatedXlsx(data: ConsolidatedExportData): void {
  const sheets = buildConsolidatedExportSheets(data);
  const bytes = createXlsxBytes(sheets);
  triggerFileDownload(
    `export-consolidated-${data.gradeLevel}-${data.room}.xlsx`,
    bytes as BlobPart,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
}
