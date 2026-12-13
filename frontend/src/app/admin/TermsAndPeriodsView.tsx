import { useState, type FormEvent } from 'react';
import {
  GRADING_PERIOD_LABELS,
  type AcademicTerm,
  type ApiClient,
  type GradingPeriodKey,
  type GradingPeriodStatus,
} from '@shared/index.js';
import { runWithPopup } from '../../utils/popup.js';
import { RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { useCachedQuery } from '../useCachedQuery.js';

interface TermsAndPeriodsViewProps {
  api: ApiClient;
  token: string;
}

export function TermsAndPeriodsView({ api, token }: TermsAndPeriodsViewProps) {
  const {
    data: cachedTerms,
    setData: setCachedTerms,
    loading,
    refreshing,
    error: queryError,
    reload: loadTerms,
  } = useCachedQuery(api, 'listTerms', [token], {
    loadingTitle: 'กำลังโหลดข้อมูลภาคเรียน...',
    refreshTitle: 'กำลังรีเฟรชข้อมูลภาคเรียน...',
    refreshSuccessToast: 'อัปเดตข้อมูลภาคเรียนล่าสุดแล้ว',
    errorFallback: 'โหลดข้อมูลภาคเรียนไม่สำเร็จ',
  });
  const terms = cachedTerms ?? [];
  const [actionError, setErrorMessage] = useState<string | null>(null);
  const errorMessage = actionError ?? queryError;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [academicYear, setAcademicYear] = useState('');
  const [termNumber, setTermNumber] = useState('');
  const [activateOnCreate, setActivateOnCreate] = useState(true);

  const handleCreateTerm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const label = `${termNumber.trim()}/${academicYear.trim()}`;
    const created = await runWithPopup({
      loadingTitle: 'กำลังสร้างภาคเรียน...',
      successTitle: `สร้างภาคเรียน ${label} เรียบร้อยแล้ว`,
      errorFallback: 'สร้างภาคเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.createTerm({
          token,
          academicYear,
          termNumber,
          displayLabel: label,
          activate: activateOnCreate,
        }),
    });
    if (created) {
      setAcademicYear('');
      setTermNumber('');
      await loadTerms();
    }
  };

  const handleSetActive = async (termId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังตั้งค่าภาคเรียนปัจจุบัน...',
      successTitle: 'ตั้งค่าภาคเรียนปัจจุบันเรียบร้อยแล้ว',
      errorFallback: 'ตั้งค่าภาคเรียนปัจจุบันไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () => api.setActiveTerm({ token, termId }),
    });
    if (updated) {
      await loadTerms();
    }
  };

  const updateTermControl = async (options: {
    loadingTitle: string;
    successTitle: string;
    errorFallback: string;
    task: () => Promise<AcademicTerm>;
  }) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      ...options,
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
    });
    if (updated) {
      setCachedTerms((prev) =>
        (prev ?? []).map((t) => (t.id === updated.id ? updated : t)),
      );
    }
  };

  const handlePeriodStatusChange = async (
    termId: string,
    periodKey: GradingPeriodKey,
    status: GradingPeriodStatus,
  ) => {
    await updateTermControl({
      loadingTitle: 'กำลังอัปเดตสถานะช่วงคะแนน...',
      successTitle: `อัปเดตสถานะช่วงคะแนน ${GRADING_PERIOD_LABELS[periodKey]} แล้ว`,
      errorFallback: 'เปลี่ยนสถานะช่วงคะแนนไม่สำเร็จ',
      task: () =>
        api.setGradingPeriodStatus({
          token,
          termId,
          periodKey,
          status,
        }),
    });
  };

  const handlePeriodReleaseToggle = async (
    termId: string,
    periodKey: GradingPeriodKey,
    released: boolean,
  ) => {
    const periodLabel = GRADING_PERIOD_LABELS[periodKey];
    await updateTermControl({
      loadingTitle: released
        ? 'กำลังเปิดประกาศผลคะแนน...'
        : 'กำลังปิดประกาศผลคะแนน...',
      successTitle: released
        ? `เปิดประกาศผลคะแนนช่วง${periodLabel}ให้นักเรียนดูแล้ว`
        : `ปิดประกาศผลคะแนนช่วง${periodLabel}แล้ว`,
      errorFallback: 'อัปเดตสถานะการประกาศผลคะแนนไม่สำเร็จ',
      task: () =>
        api.setGradingPeriodRelease({
          token,
          termId,
          periodKey,
          released,
        }),
    });
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2>ภาคเรียนและช่วงคะแนน</h2>
            <RefreshingPill visible={refreshing} />
          </div>
          <RefreshButton
            onClick={() => void loadTerms({ manual: true })}
            disabled={loading || refreshing}
          />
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

        <form onSubmit={handleCreateTerm} className="grid-form">
          <label className="field">
            <span>ปีการศึกษา</span>
            <input
              type="text"
              placeholder="เช่น 2569"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>ภาคเรียนที่</span>
            <input
              type="text"
              placeholder="เช่น 1"
              value={termNumber}
              onChange={(e) => setTermNumber(e.target.value)}
              required
            />
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={activateOnCreate}
              onChange={(e) => setActivateOnCreate(e.target.checked)}
            />
            <span>ตั้งเป็นภาคเรียนปัจจุบันทันที</span>
          </label>
          <div className="form-action-end">
            <button type="submit" className="btn-primary">
              สร้างภาคเรียน
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <h3>รายการภาคเรียน ({terms.length})</h3>
        {loading ? (
          <p>กำลังโหลด...</p>
        ) : terms.length === 0 ? (
          <p className="subtitle">ยังไม่มีภาคเรียนในระบบ</p>
        ) : (
          <div className="stack">
            {terms.map((term) => (
              <div key={term.id} className="subcard">
                <div className="row-between">
                  <div>
                    <strong>{term.displayLabel}</strong>{' '}
                    {term.isActive ? (
                      <span className="badge badge-success">ภาคเรียนปัจจุบัน</span>
                    ) : (
                      <span className="badge badge-muted">ภาคเรียนเก่า (ครูอ่านอย่างเดียว)</span>
                    )}
                  </div>
                  {!term.isActive && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void handleSetActive(term.id)}
                    >
                      ตั้งเป็นภาคเรียนปัจจุบัน
                    </button>
                  )}
                </div>

                <div className="table-scroll" style={{ marginTop: '0.75rem' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ช่วงคะแนน</th>
                        <th>สถานะการเปิดรับสำหรับครู</th>
                        <th>การประกาศผลคะแนนให้นักเรียนดู</th>
                      </tr>
                    </thead>
                    <tbody>
                      {term.periodControls.map((control) => {
                        const periodLabel = GRADING_PERIOD_LABELS[control.periodKey];
                        return (
                          <tr key={control.periodKey}>
                            <td>{periodLabel}</td>
                            <td>
                              <select
                                aria-label={`สถานะช่วงคะแนน ${periodLabel}`}
                                value={control.status}
                                disabled={!term.isActive}
                                onChange={(e) =>
                                  void handlePeriodStatusChange(
                                    term.id,
                                    control.periodKey,
                                    e.target.value as GradingPeriodStatus,
                                  )
                                }
                              >
                                <option value="hidden">ยังไม่เปิด (ซ่อนจากครู)</option>
                                <option value="open">เปิดรับ (กรอก/แก้ไขได้)</option>
                                <option value="locked">ปิดรับแล้ว (อ่านอย่างเดียว)</option>
                              </select>
                            </td>
                            <td>
                              <div className="row-actions" style={{ alignItems: 'center' }}>
                                <span
                                  className={
                                    control.studentReleased
                                      ? 'badge badge-success'
                                      : 'badge badge-muted'
                                  }
                                >
                                  {control.studentReleased
                                    ? 'เปิดประกาศผลให้นักเรียนดู'
                                    : 'ยังไม่ประกาศ'}
                                </span>
                                <button
                                  type="button"
                                  className={
                                    control.studentReleased
                                      ? 'btn-secondary'
                                      : 'btn-primary'
                                  }
                                  aria-label={`${control.studentReleased ? 'ปิดประกาศผลคะแนน' : 'เปิดประกาศผลคะแนน'} ${periodLabel} (${term.displayLabel})`}
                                  aria-pressed={control.studentReleased}
                                  onClick={() =>
                                    void handlePeriodReleaseToggle(
                                      term.id,
                                      control.periodKey,
                                      !control.studentReleased,
                                    )
                                  }
                                >
                                  {control.studentReleased
                                    ? 'ปิดประกาศผล'
                                    : 'เปิดประกาศผล'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
