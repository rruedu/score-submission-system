import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  GRADING_PERIOD_LABELS,
  SUBMISSION_STATUS_LABELS,
  type ApiClient,
  type GradingPeriodKey,
  type ScoreCellUpdate,
  type TeachingAssignmentDetail,
} from '@shared/index.js';
import {
  confirmDialog,
  runWithPopup,
  showSuccessToast,
} from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import {
  downloadScoreFormCsv,
  downloadScoreFormXlsx,
} from '../../utils/scoreForm.js';
import {
  applyScoreGridPaste,
  buildDraftCells,
  cellKey,
  deriveScoreGridState,
  resolveNextGridCell,
} from '../../utils/scoreGrid.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery, useTermAssignments } from '../useCachedQuery.js';
import { ScoreFormImportSection } from './ScoreFormImportSection.js';

interface ScoreEntryGridViewProps {
  api: ApiClient;
  token: string;
  initialAssignmentId?: string;
  onDirtyChange?: (dirty: boolean) => void;
}

export function ScoreEntryGridView({
  api,
  token,
  initialAssignmentId,
  onDirtyChange,
}: ScoreEntryGridViewProps) {
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  } = useAcademicTerms(api, token);
  const {
    assignments,
    selectedAssignmentId,
    setSelectedAssignmentId,
    assignmentsLoading,
    assignmentsError,
  } = useTermAssignments(api, token, selectedTermId, {
    enabled: !termsLoading,
    initialAssignmentId,
  });

  const cellInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const isDirtyRef = useRef(false);
  const [draftCells, setDraftCells] = useState<Record<string, string>>({});

  const detailQuery = useCachedQuery(
    api,
    'getTeachingAssignmentDetail',
    selectedAssignmentId ? [token, selectedAssignmentId] : null,
    {
      loadingTitle: 'กำลังโหลดตารางคะแนน...',
      refreshTitle: 'กำลังรีเฟรชตารางคะแนน...',
      refreshSuccessToast: 'อัปเดตตารางคะแนนล่าสุดแล้ว',
      errorFallback: 'โหลดตารางคะแนนไม่สำเร็จ',
      onData: (nextDetail, { manual }) => {
        if (manual || !isDirtyRef.current) {
          setDraftCells(buildDraftCells(nextDetail));
        }
      },
    },
  );

  const detail = detailQuery.data ?? null;
  const loading = assignmentsLoading || detailQuery.loading;
  const refreshing = detailQuery.refreshing;
  const [saving, setSaving] = useState(false);
  const [actionError, setErrorMessage] = useState<string | null>(null);
  const errorMessage =
    actionError ?? detailQuery.error ?? assignmentsError ?? termsError;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const hydrateFromDetail = useCallback(
    (nextDetail: TeachingAssignmentDetail) => {
      detailQuery.setData(nextDetail);
      setDraftCells(buildDraftCells(nextDetail));
    },
    [detailQuery.setData],
  );

  const loadDetail = detailQuery.reload;

  const handleManualRefresh = async () => {
    await handleTermOrAssignmentSwitch(async () => {
      await reloadTerms();
      await loadDetail({ manual: true });
    });
  };

  const {
    dirtyUpdates,
    cellErrors,
    rowTotals,
    openPeriodsAllFilled,
    openPeriodFilledCounts,
  } = useMemo(
    () => deriveScoreGridState(detail, draftCells),
    [detail, draftCells],
  );

  const isDirty = dirtyUpdates.length > 0;
  const hasCellErrors = Object.keys(cellErrors).length > 0;
  isDirtyRef.current = isDirty;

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
    setDraftCells((prev) =>
      applyScoreGridPaste(detail, prev, startRowIdx, startPeriodIdx, text),
    );
  };

  const handleCellKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    periodIdx: number,
  ) => {
    if (!detail) {
      return;
    }
    const nextKey = resolveNextGridCell(detail, rowIdx, periodIdx, event.key);
    if (!nextKey) {
      return;
    }
    event.preventDefault();
    cellInputRefs.current[nextKey]?.focus();
  };

  const handleBatchSave = async () => {
    if (!detail || !isDirty || hasCellErrors) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await runWithPopup({
        loadingTitle: 'กำลังบันทึกคะแนน...',
        successTitle: 'บันทึกคะแนนเรียบร้อยแล้ว',
        errorFallback: 'บันทึกคะแนนไม่สำเร็จ',
        onError: setErrorMessage,
        onSuccess: setStatusMessage,
        task: () =>
          api.saveScoreBatch({
            token,
            assignmentId: detail.assignment.id,
            updates: dirtyUpdates,
          }),
      });
      if (updated) {
        hydrateFromDetail(updated);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmFormImport = async (updates: ScoreCellUpdate[]) => {
    if (!detail) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await runWithPopup({
        loadingTitle: 'กำลังนำเข้าคะแนนจากไฟล์...',
        successTitle: 'นำเข้าคะแนนจากไฟล์เรียบร้อยแล้ว',
        errorFallback: 'นำเข้าคะแนนจากไฟล์ไม่สำเร็จ',
        onError: setErrorMessage,
        onSuccess: setStatusMessage,
        task: () =>
          api.saveScoreBatch({
            token,
            assignmentId: detail.assignment.id,
            updates,
          }),
      });
      if (updated) {
        hydrateFromDetail(updated);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitPeriod = async (periodKey: GradingPeriodKey) => {
    if (!detail || isDirty) {
      return;
    }
    const confirmed = await confirmDialog(
      `ยืนยันส่งคะแนน ${GRADING_PERIOD_LABELS[periodKey]}`,
      'เมื่อยืนยันส่งแล้ว สถานะบนแดชบอร์ดจะเปลี่ยนเป็น "ส่งแล้ว"',
      'ยืนยันส่งคะแนน',
    );
    if (!confirmed) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const updated = await runWithPopup({
        loadingTitle: `กำลังยืนยันส่งคะแนน ${GRADING_PERIOD_LABELS[periodKey]}...`,
        successTitle: `ยืนยันส่งคะแนน ${GRADING_PERIOD_LABELS[periodKey]} เรียบร้อยแล้ว`,
        errorFallback: 'ยืนยันส่งคะแนนไม่สำเร็จ',
        onError: setErrorMessage,
        onSuccess: setStatusMessage,
        task: () =>
          api.submitGradingPeriod({
            token,
            assignmentId: detail.assignment.id,
            periodKey,
          }),
      });
      if (updated) {
        hydrateFromDetail(updated);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTermOrAssignmentSwitch = async (fn: () => void) => {
    if (isDirty) {
      const ok = await confirmDialog(
        'มีการแก้ไขคะแนนที่ยังไม่บันทึก',
        'ต้องการละทิ้งการเปลี่ยนแปลงหรือไม่?',
        'ละทิ้งการเปลี่ยนแปลง',
      );
      if (!ok) {
        return;
      }
    }
    fn();
  };

  const visiblePeriods = detail?.assignment.visiblePeriods ?? [];
  const openPeriods = visiblePeriods.filter((p) => p.status === 'open');

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2>กรอกและนำเข้าคะแนน</h2>
            <RefreshingPill visible={refreshing} />
          </div>
          <div className="row-actions" style={{ alignItems: 'flex-end' }}>
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  void handleTermOrAssignmentSwitch(() =>
                    setSelectedTermId(nextId),
                  );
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
                  void handleTermOrAssignmentSwitch(() =>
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
            <RefreshButton
              onClick={() => void handleManualRefresh()}
              disabled={loading || refreshing || saving}
            />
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

        {loading && !detail ? (
          <LoadingCard message="กำลังโหลดตารางคะแนน..." />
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
              <ScoreFormImportSection
                detail={detail}
                saving={saving}
                onImportConfirm={handleConfirmFormImport}
                onParseError={setErrorMessage}
              />
            )}

            {openPeriods.length > 0 && (
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                {openPeriods.map((period) => {
                  const allFilled = Boolean(
                    openPeriodsAllFilled[period.periodKey],
                  );
                  const counts = openPeriodFilledCounts[period.periodKey];
                  const countLabel = counts
                    ? ` (${counts.filledCount}/${counts.totalCount} คน)`
                    : '';
                  return (
                    <button
                      key={period.periodKey}
                      type="button"
                      className="btn-secondary"
                      disabled={!allFilled || isDirty || hasCellErrors || saving}
                      onClick={() => void handleSubmitPeriod(period.periodKey)}
                    >
                      ยืนยันส่งคะแนน {GRADING_PERIOD_LABELS[period.periodKey]}
                      {countLabel}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="table-scroll score-grid-scroll">
              <table className="data-table score-grid-table">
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
                    const total = rowTotals[student.studentId] ?? null;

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
                        <td>{total ?? '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {isDirty && (
              <div
                className="sticky-save-bar"
                data-testid="sticky-save-bar"
                role="region"
                aria-label="แถบบันทึกคะแนนด่วน"
              >
                <div className="row-actions" style={{ alignItems: 'center' }}>
                  <span className="badge badge-warn">
                    แก้ไขที่ยังไม่บันทึก {dirtyUpdates.length} ช่อง
                  </span>
                  {hasCellErrors && (
                    <span className="subtitle" style={{ color: '#9f1239' }}>
                      พบค่าไม่ถูกต้อง {Object.keys(cellErrors).length} ช่อง
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!isDirty || hasCellErrors || saving}
                  onClick={() => void handleBatchSave()}
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกคะแนนทั้งหมด'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
