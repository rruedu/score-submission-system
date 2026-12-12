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
  type ApiClient,
  type GradingPeriodKey,
  type ScoreCellUpdate,
  type SubmissionStatus,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import {
  confirmDialog,
  runWithPopup,
  showSuccessToast,
  withColdLoadingPopup,
} from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import {
  downloadScoreFormCsv,
  downloadScoreFormXlsx,
} from '../../utils/scoreForm.js';
import { sumVisibleScores } from '../../utils/scoreSummary.js';
import { getErrorMessage } from '../errors.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { ScoreFormImportSection } from './ScoreFormImportSection.js';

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
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  } = useAcademicTerms(api, token);
  const initialCachedAssignments = selectedTermId
    ? peekCached<TeachingAssignmentSummary[]>(
        api,
        cacheKeys.assignments(token, selectedTermId),
      )
    : undefined;
  const resolvedInitialAssignmentId =
    initialAssignmentId || initialCachedAssignments?.[0]?.id || '';
  const initialCachedDetail = resolvedInitialAssignmentId
    ? peekCached<TeachingAssignmentDetail>(
        api,
        cacheKeys.assignmentDetail(token, resolvedInitialAssignmentId),
      )
    : undefined;

  const [assignments, setAssignments] = useState<TeachingAssignmentSummary[]>(
    () => initialCachedAssignments ?? [],
  );
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    resolvedInitialAssignmentId,
  );
  const [detail, setDetail] = useState<TeachingAssignmentDetail | null>(
    () => initialCachedDetail ?? null,
  );
  const [draftCells, setDraftCells] = useState<Record<string, string>>(() => {
    if (!initialCachedDetail) {
      return {};
    }
    const drafts: Record<string, string> = {};
    for (const student of initialCachedDetail.students) {
      for (const period of initialCachedDetail.assignment.visiblePeriods) {
        drafts[cellKey(student.studentId, period.periodKey)] = formatScoreValue(
          student.scores[period.periodKey],
        );
      }
    }
    return drafts;
  });
  const [loading, setLoading] = useState(!initialCachedDetail);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const cellInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const isDirtyRef = useRef(false);

  useEffect(() => {
    if (initialAssignmentId) {
      setSelectedAssignmentId(initialAssignmentId);
    }
  }, [initialAssignmentId]);

  useEffect(() => {
    if (termsError) {
      setErrorMessage(termsError);
    }
  }, [termsError]);

  useEffect(() => {
    if (termsLoading) {
      return;
    }
    if (!selectedTermId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const cachedList = peekCached<TeachingAssignmentSummary[]>(
      api,
      cacheKeys.assignments(token, selectedTermId),
    );
    if (cachedList) {
      setAssignments(cachedList);
      if (cachedList.length === 0) {
        setSelectedAssignmentId('');
        setDetail(null);
        setLoading(false);
      } else {
        setSelectedAssignmentId((prev) =>
          prev && cachedList.some((a) => a.id === prev) ? prev : cachedList[0]!.id,
        );
      }
    } else {
      setLoading(true);
    }

    withColdLoadingPopup(
      !cachedList,
      'กำลังโหลดรายวิชาที่สอน...',
      () => api.listTeachingAssignments(token, selectedTermId),
    )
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
        setSelectedAssignmentId((prev) =>
          prev && list.some((a) => a.id === prev) ? prev : list[0]!.id,
        );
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
  }, [api, token, selectedTermId, termsLoading]);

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

  const loadDetail = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!selectedAssignmentId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const cachedDetail = peekCached<TeachingAssignmentDetail>(
        api,
        cacheKeys.assignmentDetail(token, selectedAssignmentId),
      );
      if (cachedDetail && !options?.manual) {
        if (!isDirtyRef.current) {
          hydrateFromDetail(cachedDetail);
        }
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!cachedDetail);
        setRefreshing(Boolean(cachedDetail));
      }

      setErrorMessage(null);
      try {
        const nextDetail = await withColdLoadingPopup(
          !cachedDetail || Boolean(options?.manual),
          options?.manual ? 'กำลังรีเฟรชตารางคะแนน...' : 'กำลังโหลดตารางคะแนน...',
          () => api.getTeachingAssignmentDetail(token, selectedAssignmentId),
        );
        if (options?.manual || !isDirtyRef.current) {
          hydrateFromDetail(nextDetail);
        } else {
          setDetail(nextDetail);
        }
        if (options?.manual) {
          showSuccessToast('อัปเดตตารางคะแนนล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error, 'โหลดตารางคะแนนไม่สำเร็จ'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token, selectedAssignmentId, hydrateFromDetail],
  );

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleManualRefresh = async () => {
    await handleTermOrAssignmentSwitch(async () => {
      await reloadTerms();
      await loadDetail({ manual: true });
    });
  };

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
  const visibleKeys = visiblePeriods.map((p) => p.periodKey);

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
                    const draftNumeric: Partial<Record<GradingPeriodKey, number | null>> =
                      {};
                    for (const period of visiblePeriods) {
                      const check = validateCellDraft(
                        draftCells[cellKey(student.studentId, period.periodKey)] ?? '',
                        period.maxScore,
                      );
                      draftNumeric[period.periodKey] = check.valid
                        ? check.numeric
                        : null;
                    }
                    const { total } = sumVisibleScores(draftNumeric, visibleKeys);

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
          </div>
        )}
      </section>
    </div>
  );
}
