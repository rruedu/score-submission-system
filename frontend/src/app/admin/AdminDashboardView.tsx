import { useMemo, useState } from 'react';
import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  SUBMISSION_STATUS_LABELS,
  type ApiClient,
  type GradingPeriodKey,
  type SubmissionStatus,
  type TeachingAssignmentDetail,
} from '@shared/index.js';
import {
  downloadConsolidatedXlsx,
  downloadSingleAssignmentXlsx,
} from '../../utils/adminExport.js';
import { runWithPopup, showErrorModal } from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery } from '../useCachedQuery.js';

interface AdminDashboardViewProps {
  api: ApiClient;
  token: string;
  onGoToTerms?: () => void;
}

export function AdminDashboardView({
  api,
  token,
  onGoToTerms,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<'submissions' | 'audit'>(
    'submissions',
  );
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  } = useAcademicTerms(api, token);
  const dashboardQuery = useCachedQuery(
    api,
    'getAdminDashboard',
    !termsLoading && selectedTermId ? [token, selectedTermId] : null,
    {
      loadingTitle: 'กำลังโหลดแดชบอร์ด...',
      refreshTitle: 'กำลังรีเฟรชแดชบอร์ด...',
      refreshSuccessToast: 'อัปเดตแดชบอร์ดล่าสุดแล้ว',
      errorFallback: 'โหลดแดชบอร์ดไม่สำเร็จ',
    },
  );
  const auditLogsQuery = useCachedQuery(
    api,
    'listAuditLogs',
    activeTab === 'audit' ? [{ token, limit: 200 }] : null,
    {
      loadingTitle: 'กำลังโหลดประวัติการใช้งาน...',
      refreshTitle: 'กำลังรีเฟรชประวัติการใช้งาน...',
      refreshSuccessToast: 'อัปเดตประวัติการใช้งานล่าสุดแล้ว',
      errorFallback: 'โหลดประวัติการใช้งานไม่สำเร็จ',
    },
  );
  const dashboard = dashboardQuery.data ?? null;
  const auditLogs = auditLogsQuery.data ?? [];
  const loading = dashboardQuery.loading;
  const refreshing = dashboardQuery.refreshing;
  const [inspectedDetail, setInspectedDetail] =
    useState<TeachingAssignmentDetail | null>(null);
  const [actionError, setErrorMessage] = useState<string | null>(null);
  const errorMessage = actionError ?? dashboardQuery.error ?? termsError;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [gradeFilter, setGradeFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState<GradingPeriodKey | ''>('');
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | ''>('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditSearch, setAuditSearch] = useState('');

  const loadDashboard = dashboardQuery.reload;

  const handleManualRefresh = async () => {
    setErrorMessage(null);
    await reloadTerms();
    await loadDashboard({ manual: true });
  };

  const distinctGrades = useMemo(
    () =>
      [...new Set(dashboard?.items.map((i) => i.assignment.gradeLevel) ?? [])].sort(),
    [dashboard],
  );
  const distinctRooms = useMemo(
    () =>
      [...new Set(dashboard?.items.map((i) => i.assignment.room) ?? [])].sort((a, b) =>
        a.localeCompare(b, 'th', { numeric: true }),
      ),
    [dashboard],
  );
  const distinctTeachers = useMemo(
    () =>
      [...new Set(dashboard?.items.map((i) => i.assignment.teacherName) ?? [])].sort(),
    [dashboard],
  );

  const filteredItems = useMemo(() => {
    if (!dashboard) {
      return [];
    }
    return dashboard.items.filter(({ assignment }) => {
      if (gradeFilter && assignment.gradeLevel !== gradeFilter) {
        return false;
      }
      if (roomFilter && assignment.room !== roomFilter) {
        return false;
      }
      if (teacherFilter && assignment.teacherName !== teacherFilter) {
        return false;
      }
      if (statusFilter) {
        if (periodFilter) {
          if (assignment.submissionStatuses[periodFilter] !== statusFilter) {
            return false;
          }
        } else if (
          !GRADING_PERIOD_ORDER.some(
            (pk) => assignment.submissionStatuses[pk] === statusFilter,
          )
        ) {
          return false;
        }
      }
      return true;
    });
  }, [dashboard, gradeFilter, roomFilter, teacherFilter, periodFilter, statusFilter]);

  const kpiSummary = useMemo(() => {
    const visibleControlKeys = (dashboard?.term.periodControls ?? [])
      .filter((c) => c.status !== 'hidden')
      .map((c) => c.periodKey);
    const targetPeriods: GradingPeriodKey[] = periodFilter
      ? [periodFilter]
      : visibleControlKeys.length > 0
        ? visibleControlKeys
        : [...GRADING_PERIOD_ORDER];

    let totalSlots = 0;
    let submittedSlots = 0;
    let draftSlots = 0;
    let notStartedSlots = 0;

    for (const { assignment } of filteredItems) {
      for (const pk of targetPeriods) {
        totalSlots += 1;
        const st = assignment.submissionStatuses[pk];
        if (st === 'submitted') {
          submittedSlots += 1;
        } else if (st === 'draft') {
          draftSlots += 1;
        } else {
          notStartedSlots += 1;
        }
      }
    }

    const submittedPercent =
      totalSlots > 0 ? Math.round((submittedSlots / totalSlots) * 100) : 0;

    return {
      assignmentCount: filteredItems.length,
      totalSlots,
      submittedSlots,
      draftSlots,
      notStartedSlots,
      submittedPercent,
    };
  }, [dashboard, filteredItems, periodFilter]);

  const distinctAuditActions = useMemo(
    () => [...new Set(auditLogs.map((l) => l.actionType))].sort(),
    [auditLogs],
  );

  const filteredAuditLogs = useMemo(() => {
    const query = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditActionFilter && log.actionType !== auditActionFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        log.actorName.toLowerCase().includes(query) ||
        log.actionType.toLowerCase().includes(query) ||
        log.summaryJson.toLowerCase().includes(query) ||
        log.targetEntityId.toLowerCase().includes(query)
      );
    });
  }, [auditLogs, auditActionFilter, auditSearch]);

  const handleToggleOverride = async (
    assignmentId: string,
    periodKey: GradingPeriodKey,
    unlocked: boolean,
  ) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังอัปเดตสิทธิ์การส่งคะแนน...',
      successTitle: unlocked
        ? `ปลดล็อกช่วง ${GRADING_PERIOD_LABELS[periodKey]} เฉพาะรายวิชาแล้ว`
        : `ล็อกคืนช่วง ${GRADING_PERIOD_LABELS[periodKey]} แล้ว`,
      errorFallback: 'เปลี่ยนสิทธิ์ปลดล็อกไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.setPeriodOverrideUnlock({
          token,
          assignmentId,
          periodKey,
          unlocked,
        }),
    });
    if (updated) {
      await loadDashboard();
    }
  };

  const handleInspect = async (assignmentId: string) => {
    setErrorMessage(null);
    const detail = await runWithPopup({
      loadingTitle: 'กำลังโหลดผลคะแนน...',
      errorFallback: 'โหลดรายละเอียดคะแนนไม่สำเร็จ',
      onError: setErrorMessage,
      task: () => api.getTeachingAssignmentDetail(token, assignmentId),
    });
    if (detail) {
      setInspectedDetail(detail);
    }
  };

  const handleExportSingle = async (assignmentId: string) => {
    setErrorMessage(null);
    const detail = await runWithPopup({
      loadingTitle: 'กำลังสร้างไฟล์ส่งออก...',
      successTitle: 'ส่งออกไฟล์รายวิชาเรียบร้อยแล้ว',
      errorFallback: 'ส่งออกไฟล์รายวิชาไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () => api.getTeachingAssignmentDetail(token, assignmentId),
    });
    if (detail) {
      downloadSingleAssignmentXlsx(detail);
    }
  };

  const handleExportConsolidated = async () => {
    if (!selectedTermId || !gradeFilter || !roomFilter) {
      const msg = 'กรุณาเลือกทั้งระดับชั้นและห้องก่อนส่งออกสรุปรวมทั้งห้อง';
      setErrorMessage(msg);
      await showErrorModal(msg);
      return;
    }
    setErrorMessage(null);
    const data = await runWithPopup({
      loadingTitle: 'กำลังรวบรวมคะแนนทั้งห้อง...',
      successTitle: 'ส่งออกไฟล์สรุปรวมทั้งห้องเรียบร้อยแล้ว',
      errorFallback: 'ส่งออกไฟล์สรุปรวมทั้งห้องไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.getConsolidatedExportData({
          token,
          termId: selectedTermId,
          gradeLevel: gradeFilter,
          room: roomFilter,
        }),
    });
    if (data) {
      downloadConsolidatedXlsx(data);
    }
  };

  if (terms.length === 0 && !termsLoading && !loading) {
    return (
      <section className="card">
        <h2>แดชบอร์ดและส่งออกข้อมูล</h2>
        {errorMessage ? (
          <div className="alert alert-error" role="alert">
            {errorMessage}
          </div>
        ) : (
          <div className="stack">
            <p className="subtitle">
              ยังไม่มีภาคเรียนในระบบ กรุณาสร้างภาคเรียนในเมนู &quot;ภาคเรียนและช่วงคะแนน&quot; ก่อน
            </p>
            {onGoToTerms && (
              <div>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={onGoToTerms}
                >
                  ไปสร้างภาคเรียน
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  if (termsLoading || (loading && !dashboard)) {
    return <LoadingCard message="กำลังโหลดแดชบอร์ด..." />;
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>แดชบอร์ดและส่งออกข้อมูล</h2>
            <RefreshingPill
              visible={activeTab === 'audit' ? auditLogsQuery.refreshing : refreshing}
            />
          </div>
          <div className="row-actions" role="tablist" aria-label="มุมมองแดชบอร์ดแอดมิน">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'submissions'}
              className={
                activeTab === 'submissions' ? 'btn-primary' : 'btn-secondary'
              }
              onClick={() => setActiveTab('submissions')}
            >
              สถานะการส่งคะแนน
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'audit'}
              className={activeTab === 'audit' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveTab('audit')}
            >
              ประวัติการใช้งาน
            </button>
          </div>
        </div>
      </section>

      {activeTab === 'audit' ? (
        <section className="card">
          <div className="row-between" style={{ marginBottom: '0.75rem' }}>
            <h3 style={{ margin: 0 }}>
              ประวัติการใช้งานระบบล่าสุด ({filteredAuditLogs.length})
            </h3>
            <div className="row-actions" style={{ alignItems: 'flex-end' }}>
              <label className="field">
                <span>ประเภทกิจกรรม</span>
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                >
                  <option value="">ทุกกิจกรรม</option>
                  {distinctAuditActions.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field" style={{ minWidth: '200px' }}>
                <span>ค้นหาประวัติ</span>
                <input
                  type="search"
                  placeholder="ชื่อผู้ดำเนินการ หรือรายละเอียด..."
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                />
              </label>
              <RefreshButton
                onClick={() => void auditLogsQuery.reload({ manual: true })}
                disabled={auditLogsQuery.loading || auditLogsQuery.refreshing}
              />
            </div>
          </div>

          {auditLogsQuery.error && (
            <div className="alert alert-error" role="alert">
              {auditLogsQuery.error}
            </div>
          )}

          {auditLogsQuery.loading && auditLogs.length === 0 ? (
            <LoadingCard message="กำลังโหลดประวัติการใช้งาน..." />
          ) : filteredAuditLogs.length === 0 ? (
            <p className="subtitle">ยังไม่มีประวัติการใช้งานที่ตรงกับเงื่อนไข</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>วันเวลา</th>
                    <th>ผู้ดำเนินการ</th>
                    <th>กิจกรรม</th>
                    <th>รายละเอียด</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        {log.createdAt
                          ? new Date(log.createdAt).toLocaleString('th-TH')
                          : '-'}
                      </td>
                      <td>{log.actorName || '-'}</td>
                      <td>
                        <code>{log.actionType}</code>
                      </td>
                      <td style={{ wordBreak: 'break-word' }}>
                        {log.summaryJson}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
      <>
      <section
        className="dashboard-kpi-grid"
        data-testid="dashboard-kpi-grid"
        aria-label="สรุปความคืบหน้าการส่งคะแนน"
      >
        <div className="kpi-stat-card">
          <span className="kpi-stat-label">รายวิชาที่สอน (ตามตัวกรอง)</span>
          <strong className="kpi-stat-value">{kpiSummary.assignmentCount}</strong>
          <span className="subtitle">
            รวม {kpiSummary.totalSlots} รายการช่วงคะแนน
          </span>
        </div>
        <div className="kpi-stat-card kpi-stat-success">
          <span className="kpi-stat-label">ยืนยันส่งแล้ว</span>
          <strong className="kpi-stat-value">
            {kpiSummary.submittedSlots} ({kpiSummary.submittedPercent}%)
          </strong>
          <span className="subtitle">พร้อมสรุปและพิมพ์รายงาน</span>
        </div>
        <div className="kpi-stat-card kpi-stat-warn">
          <span className="kpi-stat-label">บันทึกร่าง (Draft)</span>
          <strong className="kpi-stat-value">{kpiSummary.draftSlots}</strong>
          <span className="subtitle">กรอกคะแนนบางส่วนหรือรอยืนยันส่ง</span>
        </div>
        <div className="kpi-stat-card">
          <span className="kpi-stat-label">ยังไม่เริ่ม</span>
          <strong className="kpi-stat-value">{kpiSummary.notStartedSlots}</strong>
          <span className="subtitle">ยังไม่มีคะแนนบันทึก</span>
        </div>
      </section>

      <section className="card">
        <div className="row-between">
          <h3 style={{ margin: 0 }}>ตัวกรองและส่งออกข้อมูล</h3>
          <div className="row-actions" style={{ alignItems: 'flex-end' }}>
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => {
                  setSelectedTermId(e.target.value);
                  setInspectedDetail(null);
                }}
              >
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayLabel} {t.isActive ? '(ปัจจุบัน)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <RefreshButton
              onClick={() => void handleManualRefresh()}
              disabled={loading || refreshing}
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

        <div className="grid-form">
          <label className="field">
            <span>ระดับชั้น</span>
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
            >
              <option value="">ทุกชั้น</option>
              {distinctGrades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ห้อง</span>
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
            >
              <option value="">ทุกห้อง</option>
              {distinctRooms.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ครูผู้สอน</span>
            <select
              value={teacherFilter}
              onChange={(e) => setTeacherFilter(e.target.value)}
            >
              <option value="">ทุกคน</option>
              {distinctTeachers.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ช่วงคะแนน</span>
            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value as GradingPeriodKey | '')
              }
            >
              <option value="">ทุกช่วง</option>
              {GRADING_PERIOD_ORDER.map((pk) => (
                <option key={pk} value={pk}>
                  {GRADING_PERIOD_LABELS[pk]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>สถานะการส่ง</span>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as SubmissionStatus | '')
              }
            >
              <option value="">ทุกสถานะ</option>
              <option value="not_started">ยังไม่เริ่ม</option>
              <option value="draft">บันทึกร่าง</option>
              <option value="submitted">ส่งแล้ว</option>
            </select>
          </label>
          <div className="form-action-end">
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleExportConsolidated()}
            >
              ส่งออกสรุปรวมทั้งห้อง (.xlsx)
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <h3>สถานะรายวิชาที่สอน ({filteredItems.length})</h3>
        {loading ? (
          <p>กำลังโหลด...</p>
        ) : filteredItems.length === 0 ? (
          <p className="subtitle">ไม่พบรายวิชาที่สอนตามตัวกรอง</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>วิชา / ห้อง</th>
                  <th>ครูผู้สอน</th>
                  {GRADING_PERIOD_ORDER.map((pk) => (
                    <th key={pk}>{GRADING_PERIOD_LABELS[pk]}</th>
                  ))}
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map(({ assignment, completionByPeriod }) => {
                  const globalControls = dashboard?.term.periodControls ?? [];
                  return (
                    <tr key={assignment.id}>
                      <td>
                        <strong>
                          {assignment.subjectCode} {assignment.subjectName}
                        </strong>
                        <div className="subtitle">
                          {assignment.gradeLevel}/{assignment.room}
                        </div>
                      </td>
                      <td>{assignment.teacherName}</td>
                      {GRADING_PERIOD_ORDER.map((pk) => {
                        const status = assignment.submissionStatuses[pk];
                        const comp = completionByPeriod[pk];
                        const globalStatus =
                          globalControls.find((c) => c.periodKey === pk)?.status ??
                          'hidden';
                        const isOverridden = Boolean(
                          assignment.overrideUnlocks[pk],
                        );
                        return (
                          <td key={pk}>
                            <div>
                              <span
                                className={
                                  status === 'submitted'
                                    ? 'badge badge-success'
                                    : 'badge badge-muted'
                                }
                              >
                                {SUBMISSION_STATUS_LABELS[status]}
                              </span>
                            </div>
                            <div className="subtitle">
                              {comp.enteredCount}/{comp.totalActiveCount} คน
                            </div>
                            {dashboard?.term.isActive && globalStatus === 'locked' && (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ marginTop: '0.25rem', fontSize: '0.8rem' }}
                                onClick={() =>
                                  void handleToggleOverride(
                                    assignment.id,
                                    pk,
                                    !isOverridden,
                                  )
                                }
                              >
                                {isOverridden
                                  ? `ล็อกคืน ${GRADING_PERIOD_LABELS[pk]}`
                                  : `ปลดล็อก ${GRADING_PERIOD_LABELS[pk]}`}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => void handleInspect(assignment.id)}
                          >
                            ดูคะแนน
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => void handleExportSingle(assignment.id)}
                          >
                            ส่งออก .xlsx
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {inspectedDetail && (
        <section className="card">
          <div className="row-between">
            <h3>
              ผลคะแนน: {inspectedDetail.assignment.subjectCode}{' '}
              {inspectedDetail.assignment.subjectName} (
              {inspectedDetail.assignment.gradeLevel}/
              {inspectedDetail.assignment.room})
            </h3>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setInspectedDetail(null)}
            >
              ปิดตาราง
            </button>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>เลขที่</th>
                <th>รหัส</th>
                <th>ชื่อ-นามสกุล</th>
                {GRADING_PERIOD_ORDER.map((pk) => (
                  <th key={pk}>
                    {GRADING_PERIOD_LABELS[pk]} (
                    {inspectedDetail.assignment.maxScores[pk]})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inspectedDetail.students.map((st) => (
                <tr key={st.studentId}>
                  <td>{st.seatNumber}</td>
                  <td>{st.studentCode}</td>
                  <td>{st.fullName}</td>
                  {GRADING_PERIOD_ORDER.map((pk) => (
                    <td key={pk}>
                      {st.scores[pk] === null || st.scores[pk] === undefined
                        ? '-'
                        : st.scores[pk]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      </>
      )}
    </div>
  );
}
