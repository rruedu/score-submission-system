import { Fragment, useState, type ChangeEvent, type ReactNode } from 'react';
import type { BulkImportResult } from '@shared/index.js';
import {
  downloadImportTemplate,
  type BulkImportPreviewRowBase,
  type ImportTemplateKind,
} from '../../utils/importTemplates.js';
import { runWithPopup, showSuccessToast } from '../../utils/popup.js';
import {
  parseSpreadsheetFile,
  type ParsedSheetRow,
} from '../../utils/spreadsheet.js';
import { DownloadIcon } from '../Icons.js';
import { getErrorMessage } from '../errors.js';

export interface BulkImportPreviewColumn<TRow> {
  header: string;
  render: (row: TRow) => ReactNode;
}

interface BulkImportCardProps<TRow extends BulkImportPreviewRowBase> {
  title: string;
  supportedColumns: readonly string[];
  templateKind: ImportTemplateKind;
  fileInputLabel: string;
  readErrorFallback: string;
  previewColumns: readonly BulkImportPreviewColumn<TRow>[];
  resultColumnLabel: string;
  confirmLabel: string;
  loadingTitle: string;
  commitErrorFallback: string;
  formatSuccessMessage: (importedCount: number) => string;
  parseRows: (rows: readonly ParsedSheetRow[]) => TRow[];
  canCommit?: boolean;
  onCommit: (validRows: readonly TRow[]) => Promise<BulkImportResult>;
  onError: (message: string | null) => void;
  onStatus: (message: string | null) => void;
  onImported: () => Promise<unknown>;
}

export function BulkImportCard<TRow extends BulkImportPreviewRowBase>({
  title,
  supportedColumns,
  templateKind,
  fileInputLabel,
  readErrorFallback,
  previewColumns,
  resultColumnLabel,
  confirmLabel,
  loadingTitle,
  commitErrorFallback,
  formatSuccessMessage,
  parseRows,
  canCommit = true,
  onCommit,
  onError,
  onStatus,
  onImported,
}: BulkImportCardProps<TRow>) {
  const [previewRows, setPreviewRows] = useState<TRow[]>([]);
  const validPreviewRows = previewRows.filter((row) => !row.error);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    onError(null);
    onStatus(null);
    try {
      const parsed = await parseSpreadsheetFile(file);
      setPreviewRows(parseRows(parsed.rows));
    } catch (error) {
      onError(getErrorMessage(error, readErrorFallback));
    }
  };

  const handleCommit = async () => {
    if (!canCommit || validPreviewRows.length === 0) {
      return;
    }
    onError(null);
    onStatus(null);
    const res = await runWithPopup({
      loadingTitle,
      errorFallback: commitErrorFallback,
      onError,
      task: () => onCommit(validPreviewRows),
    });
    if (res) {
      setPreviewRows([]);
      const msg = formatSuccessMessage(res.importedCount);
      onStatus(msg);
      showSuccessToast(msg);
      await onImported();
    }
  };

  return (
    <section className="card">
      <div className="row-between">
        <div>
          <h3>{title}</h3>
          <p className="subtitle">
            คอลัมน์ที่รองรับ:{' '}
            {supportedColumns.map((col, idx) => (
              <Fragment key={col}>
                {idx > 0 && ', '}
                <code>{col}</code>
              </Fragment>
            ))}
          </p>
        </div>
        <div className="row-actions">
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => {
              downloadImportTemplate(templateKind, 'xlsx');
              showSuccessToast('ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx) เรียบร้อยแล้ว');
            }}
          >
            <DownloadIcon className="ui-icon-sm" />
            <span>ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)</span>
          </button>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => {
              downloadImportTemplate(templateKind, 'csv');
              showSuccessToast('ดาวน์โหลดไฟล์ตัวอย่าง (.csv) เรียบร้อยแล้ว');
            }}
          >
            <DownloadIcon className="ui-icon-sm" />
            <span>ดาวน์โหลดไฟล์ตัวอย่าง (.csv)</span>
          </button>
        </div>
      </div>
      <label className="field">
        <span>{fileInputLabel}</span>
        <input type="file" accept=".xlsx,.csv" onChange={handleFileChange} />
      </label>

      {previewRows.length > 0 && (
        <div className="stack" style={{ marginTop: '1rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>แถว</th>
                {previewColumns.map((col) => (
                  <th key={col.header}>{col.header}</th>
                ))}
                <th>{resultColumnLabel}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row) => (
                <tr key={row.rowNumber} className={row.error ? 'row-error' : ''}>
                  <td>{row.rowNumber}</td>
                  {previewColumns.map((col) => (
                    <td key={col.header}>{col.render(row)}</td>
                  ))}
                  <td>{row.error ?? 'พร้อมนำเข้า'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={!canCommit || validPreviewRows.length === 0}
              onClick={() => void handleCommit()}
            >
              {confirmLabel}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setPreviewRows([])}
            >
              ยกเลิกพรีวิว
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
