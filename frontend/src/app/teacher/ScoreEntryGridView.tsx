import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  GRADING_PERIOD_LABELS,
  type AcademicTerm,
  type ApiClient,
  type GradingPeriodKey,
  type ScoreCellUpdate,
  type SubmissionStatus,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import {
  buildBatchUpdatesFromPreview,
  downloadScoreFormCsv,
  downloadScoreFormXlsx,
  parseScoreFormFile,
  type ParsedScoreFormPreview,
} from '../../utils/scoreForm.js';
import { getErrorMessage } from '../errors.js';

interface ScoreEntryGridViewProps {
  api: ApiClient;
  token: string;
  initialAssignmentId?: string;
  onDirtyChange?: (dirty: boolean) => void;
}

const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  not_started: 'ยังไม่เริ่ม',
  draft: 'บันทึกร่าง',
  submitted: 'ส่งแล้ว',
};

function cellKey(studentId: string, periodKey: GradingPeriodKey): string {
  return `${studentId}::${periodKey}`;
}

function formatScoreValue(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

function validateCellDraft(
  raw: string,
  maxScore: number,
): { valid: boolean; numeric: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: true, numeric: null, error: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { valid: false, numeric: null, error: 'ต้องเป็นตัวเลข' };
  }
  if (num < 0 || num > maxScore) {
    return {
      valid: false,
      numeric: null,
      error: `ต้องอยู่ระหว่าง 0 ถึง ${maxScore}`,
    };
  }
  return { valid: true, numeric: num, error: null };
}

export function ScoreEntryGridView({
  api,
  token,
  initialAssignmentId,
  onDirtyChange,
}: ScoreEntryGridViewProps) {
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [assignments, setAssignments] = useState<TeachingAssignmentSummary[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    initialAssignmentId ?? '',
  );
  const [detail, setDetail] = useState<TeachingAssignmentDetail | null>(null);
  const [draftCells, setDraftCells] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [uploadedScoreFile, setUploadedScoreFile] = useState<File | null>(null);
  const [clearBlanksOnImport, setClearBlanksOnImport] = useState(false);
  const [formPreview, setFormPreview] = useState<ParsedScoreFormPreview | null>(
    null,
  );

  const cellInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (initialAssignmentId) {
      setSelectedAssignmentId(initialAssignmentId);
    }
  }, [initialAssignmentId]);

  useEffect(() => {
    let cancelled = false;
    api
      .listTerms(token)
      .then((termList) => {
        if (cancelled) {
          return;
        }
        setTerms(termList);
        const active = termList.find((t) => t.isActive) ?? termList[0];
        if (active) {
          setSelectedTermId(active.id);
        } else {
          setLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(getErrorMessage(error, 'โหลดภาคเรียนไม่สำเร็จ'));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, token]);

  useEffect(() => {
    if (!selectedTermId) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .listTeachingAssignments(token, selectedTermId)
      .then((list) => {
        if (cancelled) {
          return;
        }
        setAssignments(list);
        if (list.length === 0) {
          setSelectedAssignmentId('');
          setDetail(null);
          setLoading(false);
          return;
        }
        const stillExists = list.some((a) => a.id === selectedAssignmentId);
        if (!stillExists) {
          setSelectedAssignmentId(list[0]!.id);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(getErrorMessage(error, 'โหลดรายวิชาที่สอนไม่สำเร็จ'));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, token, selectedTermId, selectedAssignmentId]);

  const hydrateFromDetail = useCallback((nextDetail: TeachingAssignmentDetail) => {
    setDetail(nextDetail);
    const nextDrafts: Record<string, string> = {};
    for (const student of nextDetail.students) {
      for (const period of nextDetail.assignment.visiblePeriods) {
        nextDrafts[cellKey(student.studentId, period.periodKey)] =
          formatScoreValue(student.scores[period.periodKey]);
      }
    }
    setDraftCells(nextDrafts);
  }, []);

  const loadDetail = useCallback(async () => {
    if (!selectedAssignmentId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      const nextDetail = await api.getTeachingAssignmentDetail(
        token,
        selectedAssignmentId,
      );
      hydrateFromDetail(nextDetail);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'โหลดตารางคะแนนไม่สำเร็จ'));
    } finally {
      setLoading(false);
    }
  }, [api, token, selectedAssignmentId, hydrateFromDetail]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const dirtyUpdates = useMemo<ScoreCellUpdate[]>(() => {
    if (!detail) {
      return [];
    }
    const updates: ScoreCellUpdate[] = [];
    for (const student of detail.students) {
      for (const period of detail.assignment.visiblePeriods) {
        if (period.status !== 'open') {
          continue;
        }
        const key = cellKey(student.studentId, period.periodKey);
        const draftRaw = draftCells[key] ?? '';
        const originalRaw = formatScoreValue(student.scores[period.periodKey]);
        if (draftRaw.trim() === originalRaw.trim()) {
          continue;
        }
        const parsed = validateCellDraft(draftRaw, period.maxScore);
        updates.push({
          studentId: student.studentId,
          periodKey: period.periodKey,
          value: parsed.valid ? parsed.numeric : null,
        });
      }
    }
    return updates;
  }, [detail, draftCells]);

  const cellErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    if (!detail) {
      return errors;
    }
    for (const student of detail.students) {
      for (const period of detail.assignment.visiblePeriods) {
        if (period.status !== 'open') {
          continue;
        }
        const key = cellKey(student.studentId, period.periodKey);
        const check = validateCellDraft(draftCells[key] ?? '', period.maxScore);
        if (!check.valid && check.error) {
          errors[key] = check.error;
        }
      }
    }
    return errors;
  }, [detail, draftCells]);

  const isDirty = dirtyUpdates.length > 0;
  const hasCellErrors = Object.keys(cellErrors).length > 0;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty]);

  const handleCellChange = (
    studentId: string,
    periodKey: GradingPeriodKey,
    value: string,
  ) => {
    setStatusMessage(null);
    setDraftCells((prev) => ({
      ...prev,
      [cellKey(studentId, periodKey)]: value,
    }));
  };

  const handleCellPaste = (
    event: ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startPeriodIdx: number,
  ) => {
    if (!detail) {
      return;
    }
    const text = event.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n')) {
      return;
    }
    event.preventDefault();
    const matrix = text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((line, idx, arr) => idx < arr.length - 1 || line !== '')
      .map((line) => line.split('\t'));

    const visiblePeriods = detail.assignment.visiblePeriods;
    setDraftCells((prev) => {
      const next = { ...prev };
      for (let r = 0; r < matrix.length; r += 1) {
        const student = detail.students[startRowIdx + r];
        if (!student) {
          continue;
        }
        const rowCells = matrix[r] ?? [];
        for (let c = 0; c < rowCells.length; c += 1) {
          const period = visiblePeriods[startPeriodIdx + c];
          if (!period || period.status !== 'open') {
            continue;
          }
          next[cellKey(student.studentId, period.periodKey)] = (
            rowCells[c] ?? ''
          ).trim();
        }
      }
      return next;
    });
  };

  const handleCellKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    periodIdx: number,
  ) => {
    if (!detail) {
      return;
    }
    let nextRow = rowIdx;
    let nextCol = periodIdx;
    if (event.key === 'ArrowDown' || event.key === 'Enter') {
      nextRow += 1;
    } else if (event.key === 'ArrowUp') {
      nextRow -= 1;
    } else if (event.key === 'ArrowRight') {
      nextCol += 1;
    } else if (event.key === 'ArrowLeft') {
      nextCol -= 1;
    } else {
      return;
    }

    const targetStudent = detail.students[nextRow];
    const targetPeriod = detail.assignment.visiblePeriods[nextCol];
    if (!targetStudent || !targetPeriod) {
      return;
    }
    event.preventDefault();
    cellInputRefs.current[
      cellKey(targetStudent.studentId, targetPeriod.periodKey)
    ]?.focus();
  };

  const handleBatchSave = async () => {
    if (!detail || !isDirty || hasCellErrors) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await api.saveScoreBatch({
        token,
        assignmentId: detail.assignment.id,
        updates: dirtyUpdates,
      });
      hydrateFromDetail(updated);
      setStatusMessage('บันทึกคะแนนเรียบร้อยแล้ว');
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'บันทึกคะแนนไม่สำเร็จ'));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitPeriod = async (periodKey: GradingPeriodKey) => {
    if (!detail || isDirty) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await api.submitGradingPeriod({
        token,
        assignmentId: detail.assignment.id,
        periodKey,
      });
      hydrateFromDetail(updated);
      setStatusMessage(
        `ยืนยันส่งคะแนน ${GRADING_PERIOD_LABELS[periodKey]} เรียบร้อยแล้ว`,
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'ยืนยันส่งคะแนนไม่สำเร็จ'));
    } finally {
      setSaving(false);
    }
  };

  const handleTermOrAssignmentSwitch = (fn: () => void) => {
    if (
      isDirty &&
      !window.confirm('มีการแก้ไขคะแนนที่ยังไม่บันทึก ต้องการละทิ้งการเปลี่ยนแปลงหรือไม่?')
    ) {
      return;
    }
    setUploadedScoreFile(null);
    setFormPreview(null);
    fn();
  };

  useEffect(() => {
    if (!uploadedScoreFile || !detail) {
      return;
    }
    let cancelled = false;
    parseScoreFormFile(uploadedScoreFile, detail, clearBlanksOnImport)
      .then((preview) => {
        if (!cancelled) {
          setFormPreview(preview);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(
            getErrorMessage(error, 'ไม่สามารถอ่านไฟล์ฟอร์มคะแนนได้'),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [uploadedScoreFile, detail, clearBlanksOnImport]);

  const handleScoreFormUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setUploadedScoreFile(file);
  };

  const handleConfirmFormImport = async () => {
    if (!detail || !formPreview || formPreview.hasErrors) {
      return;
    }
    const updates = buildBatchUpdatesFromPreview(formPreview, detail);
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await api.saveScoreBatch({
        token,
        assignmentId: detail.assignment.id,
        updates,
      });
      hydrateFromDetail(updated);
      setUploadedScoreFile(null);
      setFormPreview(null);
      setStatusMessage('นำเข้าคะแนนจากไฟล์เรียบร้อยแล้ว');
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'นำเข้าคะแนนจากไฟล์ไม่สำเร็จ'));
    } finally {
      setSaving(false);
    }
  };

  const visiblePeriods = detail?.assignment.visiblePeriods ?? [];
  const openPeriods = visiblePeriods.filter((p) => p.status === 'open');

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <h2>กรอกและนำเข้าคะแนน</h2>
          <div className="row-actions">
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  handleTermOrAssignmentSwitch(() => setSelectedTermId(nextId));
                }}
              >
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayLabel}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>รายวิชาที่สอน</span>
              <select
                value={selectedAssignmentId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  handleTermOrAssignmentSwitch(() =>
                    setSelectedAssignmentId(nextId),
                  );
                }}
              >
                {assignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.subjectCode} {a.subjectName} ({a.gradeLevel}/{a.room})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {errorMessage && (
          <div className="alert alert-error" role="alert">
            {errorMessage}
          </div>
        )}
        {statusMessage && (
          <div className="alert alert-success" role="status">
            {statusMessage}
          </div>
        )}

        {loading ? (
          <p>กำลังโหลดตารางคะแนน...</p>
        ) : !detail ? (
          <p className="subtitle">ยังไม่มีรายวิชาที่สอนในภาคเรียนนี้</p>
        ) : visiblePeriods.length === 0 ? (
          <p className="subtitle">
            แอดมินยังไม่เปิดช่วงคะแนนให้กรอกในภาคเรียนนี้
          </p>
        ) : (
          <div className="stack">
            <div className="row-between">
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                {visiblePeriods.map((period) => (
                  <span
                    key={period.periodKey}
                    className={
                      period.submissionStatus === 'submitted'
                        ? 'badge badge-success'
                        : 'badge badge-muted'
                    }
                  >
                    {GRADING_PERIOD_LABELS[period.periodKey]}:{' '}
                    {SUBMISSION_STATUS_LABELS[period.submissionStatus]} (
                    {period.status === 'open' ? 'เปิดกรอก' : 'ปิดรับ'})
                  </span>
                ))}
                {isDirty && (
                  <span className="badge badge-warn">
                    มีการแก้ไขที่ยังไม่บันทึก
                  </span>
                )}
              </div>

              <div className="row-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => downloadScoreFormXlsx(detail)}
                >
                  โหลดฟอร์ม (.xlsx)
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => downloadScoreFormCsv(detail)}
                >
                  โหลดฟอร์ม (.csv)
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!isDirty || hasCellErrors || saving}
                  onClick={() => void handleBatchSave()}
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกคะแนน'}
                </button>
              </div>
            </div>

            {openPeriods.length > 0 && (
              <div className="subcard">
                <div className="row-between">
                  <label className="field">
                    <span>นำเข้าไฟล์ฟอร์มคะแนน (.xlsx / .csv)</span>
                    <input
                      type="file"
                      accept=".xlsx,.csv"
                      onChange={handleScoreFormUpload}
                    />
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
                        onClick={() => void handleConfirmFormImport()}
                      >
                        ยืนยันนำเข้าคะแนนจากไฟล์
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setUploadedScoreFile(null);
                          setFormPreview(null);
                        }}
                      >
                        ยกเลิกพรีวิวไฟล์
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {openPeriods.length > 0 && (
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                {openPeriods.map((period) => {
                  const allFilled =
                    detail.students.length > 0 &&
                    detail.students.every((student) => {
                      const val =
                        draftCells[cellKey(student.studentId, period.periodKey)] ??
                        '';
                      return val.trim() !== '';
                    });
                  return (
                    <button
                      key={period.periodKey}
                      type="button"
                      className="btn-secondary"
                      disabled={!allFilled || isDirty || hasCellErrors || saving}
                      onClick={() => void handleSubmitPeriod(period.periodKey)}
                    >
                      ยืนยันส่งคะแนน {GRADING_PERIOD_LABELS[period.periodKey]}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>เลขที่</th>
                    <th>รหัส</th>
                    <th>ชื่อ-นามสกุล</th>
                    {visiblePeriods.map((period) => (
                      <th key={period.periodKey}>
                        {GRADING_PERIOD_LABELS[period.periodKey]} (เต็ม{' '}
                        {period.maxScore})
                      </th>
                    ))}
                    <th>รวมที่เปิดแสดง</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.students.map((student, rowIdx) => {
                    let visibleSum = 0;
                    let hasAnyValue = false;
                    for (const period of visiblePeriods) {
                      const raw =
                        draftCells[
                          cellKey(student.studentId, period.periodKey)
                        ] ?? '';
                      const check = validateCellDraft(raw, period.maxScore);
                      if (check.valid && check.numeric !== null) {
                        visibleSum += check.numeric;
                        hasAnyValue = true;
                      }
                    }

                    return (
                      <tr key={student.studentId}>
                        <td>{student.seatNumber}</td>
                        <td>{student.studentCode}</td>
                        <td>{student.fullName}</td>
                        {visiblePeriods.map((period, periodIdx) => {
                          const key = cellKey(
                            student.studentId,
                            period.periodKey,
                          );
                          const raw = draftCells[key] ?? '';
                          const err = cellErrors[key];
                          return (
                            <td key={period.periodKey}>
                              <input
                                ref={(el) => {
                                  cellInputRefs.current[key] = el;
                                }}
                                type="text"
                                inputMode="decimal"
                                aria-label={`คะแนน ${GRADING_PERIOD_LABELS[period.periodKey]} ของ ${student.fullName}`}
                                className={
                                  err ? 'score-input score-input-error' : 'score-input'
                                }
                                value={raw}
                                disabled={period.status !== 'open'}
                                onChange={(e) =>
                                  handleCellChange(
                                    student.studentId,
                                    period.periodKey,
                                    e.target.value,
                                  )
                                }
                                onPaste={(e) =>
                                  handleCellPaste(e, rowIdx, periodIdx)
                                }
                                onKeyDown={(e) =>
                                  handleCellKeyDown(e, rowIdx, periodIdx)
                                }
                              />
                              {err && <div className="cell-error">{err}</div>}
                            </td>
                          );
                        })}
                        <td>
                          {hasAnyValue ? Number(visibleSum.toFixed(2)) : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
