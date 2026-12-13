import * as XLSX from 'xlsx';

export interface ParsedSheetRow {
  rowNumber: number;
  cells: Record<string, string>;
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(new Uint8Array(reader.result as ArrayBuffer));
    };
    reader.onerror = () => reject(reader.error ?? new Error('File read failed'));
    reader.readAsArrayBuffer(file);
  });
}

export async function parseSpreadsheetMatrix(file: File): Promise<string[][]> {
  const bytes = await readFileBytes(file);
  const isCsv = file.name.toLowerCase().endsWith('.csv');
  const workbook = isCsv
    ? XLSX.read(new TextDecoder('utf-8').decode(bytes), { type: 'string' })
    : XLSX.read(bytes, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return [];
  }
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) {
    return [];
  }
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });
  return matrix.map((row) => row.map((cell) => String(cell ?? '').trim()));
}

export async function parseSpreadsheetFile(
  file: File,
): Promise<{ headers: string[]; rows: ParsedSheetRow[] }> {
  const matrix = await parseSpreadsheetMatrix(file);
  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = (matrix[0] ?? []).map((h) => String(h ?? '').trim());
  const rows: ParsedSheetRow[] = [];

  for (let i = 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i] ?? [];
    const cells: Record<string, string> = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c += 1) {
      const header = headers[c];
      if (!header) {
        continue;
      }
      const value = String(rawRow[c] ?? '').trim();
      if (value !== '') {
        hasValue = true;
      }
      cells[header] = value;
    }
    if (hasValue) {
      rows.push({ rowNumber: i + 1, cells });
    }
  }

  return { headers, rows };
}

export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const CSV_MIME = 'text/csv;charset=utf-8';

export interface SpreadsheetSheetInput {
  name: string;
  rows: readonly (readonly (string | number)[])[];
}

export function sanitizeFilenameSegment(value: string): string {
  return value.replace(/[^\w\u0E00-\u0E7F-]/g, '_');
}

export function createXlsxBytes(
  sheets: readonly SpreadsheetSheetInput[],
): Uint8Array {
  const workbook = XLSX.utils.book_new();
  for (const sheetDef of sheets) {
    const worksheet = XLSX.utils.aoa_to_sheet(
      sheetDef.rows.map((r) => [...r]),
    );
    XLSX.utils.book_append_sheet(
      workbook,
      worksheet,
      sheetDef.name.slice(0, 31) || 'Sheet1',
    );
  }
  const output = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(output);
}

export function createCsvWithBom(
  rows: readonly (readonly (string | number)[])[],
): string {
  const escapeCell = (value: string | number): string => {
    const str = String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const body = rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
  return `\uFEFF${body}`;
}

export function triggerFileDownload(
  filename: string,
  content: BlobPart,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadXlsxWorkbook(
  filename: string,
  sheets: readonly SpreadsheetSheetInput[],
): void {
  const bytes = createXlsxBytes(sheets);
  triggerFileDownload(filename, bytes as BlobPart, XLSX_MIME);
}

export function downloadCsvFile(
  filename: string,
  rows: readonly (readonly (string | number)[])[],
): void {
  const csv = createCsvWithBom(rows);
  triggerFileDownload(filename, csv, CSV_MIME);
}
