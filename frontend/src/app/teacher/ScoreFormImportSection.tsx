import { useEffect, useState, type ChangeEvent } from 'react';
import {
  GRADING_PERIOD_LABELS,
  type ScoreCellUpdate,
  type TeachingAssignmentDetail,
} from '@shared/index.js';
import {
  buildBatchUpdatesFromPreview,
  parseScoreFormFile,
  type ParsedScoreFormPreview,
} from '../../utils/scoreForm.js';
import { getErrorMessage } from '../errors.js';

interface ScoreFormImportSectionProps {
  detail: TeachingAssignmentDetail;
  saving: boolean;
  onImportConfirm: (updates: ScoreCellUpdate[]) => Promise<void>;
  onParseError: (message: string) => void;
}

export function ScoreFormImportSection({
  detail,
  saving,
  onImportConfirm,
  onParseError,
}: ScoreFormImportSectionProps) {
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [clearBlanksOnImport, setClearBlanksOnImport] = useState(false);
  const [formPreview, setFormPreview] = useState<ParsedScoreFormPreview | null>(
    null,
  );

  useEffect(() => {
    setUploadedFile(null);
    setFormPreview(null);
  }, [detail.assignment.id]);

  useEffect(() => {
    if (!uploadedFile) {
      return;
    }
    let cancelled = false;
    parseScoreFormFile(uploadedFile, detail, clearBlanksOnImport)
      .then((preview) => {
        if (!cancelled) {
          setFormPreview(preview);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          onParseError(
            getErrorMessage(error, 'ไม่สามารถอ่านไฟล์ฟอร์มคะแนนได้'),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [uploadedFile, detail, clearBlanksOnImport, onParseError]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setUploadedFile(file);
    }
  };

  const handleConfirm = async () => {
    if (!formPreview || formPreview.hasErrors) {
      return;
    }
    const updates = buildBatchUpdatesFromPreview(formPreview, detail);
    await onImportConfirm(updates);
    setUploadedFile(null);
    setFormPreview(null);
  };

  return (
    <div className="subcard">
      <div className="row-between">
        <label className="field">
          <span>นำเข้าไฟล์ฟอร์มคะแนน (.xlsx / .csv)</span>
          <input type="file" accept=".xlsx,.csv" onChange={handleFileChange} />
        </label>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={clearBlanksOnImport}
            onChange={(e) => setClearBlanksOnImport(e.target.checked)}
          />
          <span>ล้างค่าเดิมเมื่อช่องในไฟล์ว่าง</span>
        </label>
      </div>

      {formPreview && (
        <div className="stack" style={{ marginTop: '0.75rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>แถว</th>
                <th>รหัสนักเรียน</th>
                <th>ชื่อ-นามสกุล</th>
                <th>การเปลี่ยนแปลง / ผลตรวจ</th>
              </tr>
            </thead>
            <tbody>
              {formPreview.rows.map((row) => (
                <tr
                  key={row.rowNumber}
                  className={row.errors.length > 0 ? 'row-error' : ''}
                >
                  <td>{row.rowNumber}</td>
                  <td>{row.studentCode}</td>
                  <td>{row.studentName || '-'}</td>
                  <td>
                    {row.errors.length > 0
                      ? row.errors.join(', ')
                      : row.changes.length === 0
                        ? 'ไม่มีการเปลี่ยนแปลง'
                        : row.changes
                            .map(
                              (c) =>
                                `${GRADING_PERIOD_LABELS[c.periodKey]}: ${c.before ?? 'ว่าง'} → ${c.after ?? 'ว่าง'}`,
                            )
                            .join(' | ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={formPreview.hasErrors || saving}
              onClick={() => void handleConfirm()}
            >
              ยืนยันนำเข้าคะแนนจากไฟล์
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setUploadedFile(null);
                setFormPreview(null);
              }}
            >
              ยกเลิกพรีวิวไฟล์
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
