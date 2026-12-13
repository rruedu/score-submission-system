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
import { projectAdminDashboard } from '../../utils/adminDashboard.js';
import {
  downloadConsolidatedXlsx,
  downloadSingleAssignmentXlsx,
} from '../../utils/adminExport.js';
import { runWithPopup, showErrorModal } from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery } from '../useCachedQuery.js';
import { AuditLogsPanel } from './AuditLogsPanel.js';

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
  const dashboard = dashboardQuery.data ?? null;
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

  const loadDashboard = dashboardQuery.reload;

  const handleManualRefresh = async () => {
    setErrorMessage(null);
    await reloadTerms();
    await loadDashboard({ manual: true });
  };

  const projection = useMemo(
    () =>
      projectAdminDashboard(dashboard, {
        gradeLevel: gradeFilter,
        room: roomFilter,
        teacherName: teacherFilter,
        periodKey: periodFilter,
        status: statusFilter,
      }),
    [dashboard, gradeFilter, roomFilter, teacherFilter, periodFilter, statusFilter],
  );
  const { grades, rooms, teachers, effectiveFilter, rows, kpi } = projection;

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
    const targetGrade = effectiveFilter.gradeLevel;
    const targetRoom = effectiveFilter.room;
    if (!selectedTermId || !targetGrade || !targetRoom) {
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
          gradeLevel: targetGrade,
          room: targetRoom,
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
              visible={activeTab === 'submissions' && refreshing}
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
        <AuditLogsPanel api={api} token={token} />
      ) : (
      <>
      <section
        className="dashboard-kpi-grid"
        data-testid="dashboard-kpi-grid"
        aria-label="สรุปความคืบหน้าการส่งคะแนน"
      >
        <div className="kpi-stat-card">
          <span className="kpi-stat-label">รายวิชาที่สอน (ตามตัวกรอง)</span>
          <strong className="kpi-stat-value">{kpi.assignmentCount}</strong>
          <span className="subtitle">
            รวม {kpi.totalSlots} รายการช่วงคะแนน
          </span>
        </div>
        <div className="kpi-stat-card kpi-stat-success">
          <span className="kpi-stat-label">ยืนยันส่งแล้ว</span>
          <strong className="kpi-stat-value">
            {kpi.submittedSlots} ({kpi.submittedPercent}%)
          </strong>
          <span className="subtitle">พร้อมสรุปและพิมพ์รายงาน</span>
        </div>
        <div className="kpi-stat-card kpi-stat-warn">
          <span className="kpi-stat-label">บันทึกร่าง (Draft)</span>
          <strong className="kpi-stat-value">{kpi.draftSlots}</strong>
          <span className="subtitle">กรอกคะแนนบางส่วนหรือรอยืนยันส่ง</span>
        </div>
        <div className="kpi-stat-card">
          <span className="kpi-stat-label">ยังไม่เริ่ม</span>
          <strong className="kpi-stat-value">{kpi.notStartedSlots}</strong>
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
                  setGradeFilter('');
                  setRoomFilter('');
                  setTeacherFilter('');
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
              value={effectiveFilter.gradeLevel}
              onChange={(e) => {
                setGradeFilter(e.target.value);
                setRoomFilter('');
              }}
            >
              <option value="">ทุกชั้น</option>
              {grades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ห้อง</span>
            <select
              value={effectiveFilter.room}
              onChange={(e) => setRoomFilter(e.target.value)}
            >
              <option value="">ทุกห้อง</option>
              {rooms.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ครูผู้สอน</span>
            <select
              value={effectiveFilter.teacherName}
              onChange={(e) => setTeacherFilter(e.target.value)}
            >
              <option value="">ทุกคน</option>
              {teachers.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ช่วงคะแนน</span>
            <select
              value={effectiveFilter.periodKey}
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
              value={effectiveFilter.status}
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
        <h3>สถานะรายวิชาที่สอน ({rows.length})</h3>
        {loading ? (
          <p>กำลังโหลด...</p>
        ) : rows.length === 0 ? (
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
                {rows.map(({ item: { assignment }, periodCells }) => (
                  <tr key={assignment.id}>
                    <td>
                      <strong>
                        {assignment.subjectCode} {assignment.subjectName}
                      </strong>
                      <div className="subtitle">
                        {assignment.gradeLevel}/{assignment.room}
                        {assignment.studentScope === 'selected_students' && (
                          <>
                            {' '}
                            <span className="badge badge-muted">
                              เลือกเรียน {assignment.activeStudentCount}/
                              {assignment.roomActiveStudentCount} คน
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td>{assignment.teacherName}</td>
                    {periodCells.map((cell) => (
                      <td key={cell.periodKey}>
                        <div>
                          <span
                            className={
                              cell.status === 'submitted'
                                ? 'badge badge-success'
                                : 'badge badge-muted'
                            }
                          >
                            {SUBMISSION_STATUS_LABELS[cell.status]}
                          </span>
                        </div>
                        <div className="subtitle">
                          {cell.enteredCount}/{cell.totalActiveCount} คน
                        </div>
                        {cell.canToggleOverride && (
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ marginTop: '0.25rem', fontSize: '0.8rem' }}
                            onClick={() =>
                              void handleToggleOverride(
                                assignment.id,
                                cell.periodKey,
                                !cell.isOverridden,
                              )
                            }
                          >
                            {cell.isOverridden
                              ? `ล็อกคืน ${GRADING_PERIOD_LABELS[cell.periodKey]}`
                              : `ปลดล็อก ${GRADING_PERIOD_LABELS[cell.periodKey]}`}
                          </button>
                        )}
                      </td>
                    ))}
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
                ))}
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
