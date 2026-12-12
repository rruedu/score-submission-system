import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  GRADING_PERIOD_LABELS,
  type AcademicTerm,
  type ApiClient,
  type GradingPeriodKey,
  type GradingPeriodStatus,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import {
  runWithPopup,
  showSuccessToast,
  withColdLoadingPopup,
} from '../../utils/popup.js';
import { RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { getErrorMessage } from '../errors.js';

interface TermsAndPeriodsViewProps {
  api: ApiClient;
  token: string;
}

export function TermsAndPeriodsView({ api, token }: TermsAndPeriodsViewProps) {
  const initialCached = peekCached<AcademicTerm[]>(api, cacheKeys.terms(token));
  const [terms, setTerms] = useState<AcademicTerm[]>(() => initialCached ?? []);
  const [loading, setLoading] = useState(!initialCached);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [academicYear, setAcademicYear] = useState('');
  const [termNumber, setTermNumber] = useState('');
  const [activateOnCreate, setActivateOnCreate] = useState(true);

  const loadTerms = useCallback(
    async (options?: { manual?: boolean }) => {
      const cached = peekCached<AcademicTerm[]>(api, cacheKeys.terms(token));
      if (cached && !options?.manual) {
        setTerms(cached);
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!cached);
        setRefreshing(Boolean(cached));
      }
      setErrorMessage(null);
      try {
        const list = await withColdLoadingPopup(
          !cached || Boolean(options?.manual),
          options?.manual
            ? 'กำลังรีเฟรชข้อมูลภาคเรียน...'
            : 'กำลังโหลดข้อมูลภาคเรียน...',
          () => api.listTerms(token),
        );
        setTerms(list);
        if (options?.manual) {
          showSuccessToast('อัปเดตข้อมูลภาคเรียนล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error, 'โหลดข้อมูลภาคเรียนไม่สำเร็จ'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token],
  );

  useEffect(() => {
    void loadTerms();
  }, [loadTerms]);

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

  const handlePeriodStatusChange = async (
    termId: string,
    periodKey: GradingPeriodKey,
    status: GradingPeriodStatus,
  ) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังอัปเดตสถานะช่วงคะแนน...',
      successTitle: `อัปเดตสถานะช่วงคะแนน ${GRADING_PERIOD_LABELS[periodKey]} แล้ว`,
      errorFallback: 'เปลี่ยนสถานะช่วงคะแนนไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.setGradingPeriodStatus({
          token,
          termId,
          periodKey,
          status,
        }),
    });
    if (updated) {
      setTerms((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    }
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
                      <span className="badge badge-muted">ภาคเรียนเก่า (อ่านอย่างเดียว)</span>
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

                <table className="data-table" style={{ marginTop: '0.75rem' }}>
                  <thead>
                    <tr>
                      <th>ช่วงคะแนน</th>
                      <th>สถานะการเปิดรับสำหรับครู</th>
                    </tr>
                  </thead>
                  <tbody>
                    {term.periodControls.map((control) => (
                      <tr key={control.periodKey}>
                        <td>{GRADING_PERIOD_LABELS[control.periodKey]}</td>
                        <td>
                          <select
                            aria-label={`สถานะช่วงคะแนน ${GRADING_PERIOD_LABELS[control.periodKey]}`}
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
