import { useEffect, useState } from 'react';
import {
  GRADING_PERIOD_LABELS,
  type AccountRole,
  type ApiClient,
  type GradingPeriodKey,
  type SchoolProfile,
} from '@shared/index.js';
import {
  formatSimpleScore,
  formatThaiPrintDate,
  sumVisibleScores,
} from '../../utils/scoreSummary.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { PeriodFilterBar } from '../reports/ReportControls.js';
import { StudentScoreReportPanel } from '../reports/StudentScoreReportPanel.js';
import { SchoolBrandBlock, SchoolLogoImg } from '../SchoolBrandHeader.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery, useTermAssignments } from '../useCachedQuery.js';

export type ScoreReportTab = 'student' | 'subject';

interface ScoreReportViewProps {
  api: ApiClient;
  token: string;
  role: AccountRole;
  initialTab?: ScoreReportTab;
  initialAssignmentId?: string;
  schoolProfile: SchoolProfile;
}

type ReportMode = 'class' | 'slips';

export function ScoreReportView({
  api,
  token,
  role,
  initialTab = 'student',
  initialAssignmentId,
  schoolProfile,
}: ScoreReportViewProps) {
  const [activeTab, setActiveTab] = useState<ScoreReportTab>(() =>
    role === 'admin' ? 'student' : initialTab,
  );

  useEffect(() => {
    if (role === 'admin') {
      setActiveTab('student');
    } else {
      setActiveTab(initialTab);
    }
  }, [role, initialTab]);

  if (role === 'admin') {
    return (
      <StudentScoreReportPanel
        api={api}
        token={token}
        schoolProfile={schoolProfile}
      />
    );
  }

  return (
    <div className="stack">
      <section className="card no-print report-tab-card">
        <div className="row-between">
          <h2 style={{ margin: 0 }}>พิมพ์รายงานคะแนน</h2>
          <div className="row-actions" role="tablist" aria-label="ประเภทรายงานคะแนน">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'student'}
              className={activeTab === 'student' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveTab('student')}
            >
              ใบแจ้งผลคะแนนรายบุคคล (รวมทุกรายวิชา)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'subject'}
              className={activeTab === 'subject' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveTab('subject')}
            >
              รายงานคะแนนรายวิชาที่สอน
            </button>
          </div>
        </div>
      </section>

      {activeTab === 'student' ? (
        <StudentScoreReportPanel
          api={api}
          token={token}
          schoolProfile={schoolProfile}
        />
      ) : (
        <SubjectScoreReportPanel
          api={api}
          token={token}
          initialAssignmentId={initialAssignmentId}
          schoolProfile={schoolProfile}
        />
      )}
    </div>
  );
}

interface SubjectScoreReportPanelProps {
  api: ApiClient;
  token: string;
  initialAssignmentId?: string;
  schoolProfile: SchoolProfile;
}

function SubjectScoreReportPanel({
  api,
  token,
  initialAssignmentId,
  schoolProfile,
}: SubjectScoreReportPanelProps) {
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
    reloadAssignments,
  } = useTermAssignments(api, token, selectedTermId, {
    enabled: !termsLoading,
    initialAssignmentId,
    autoSelectFirst: false,
  });

  const [mode, setMode] = useState<ReportMode>('class');
  const [selectedPeriodKeys, setSelectedPeriodKeys] = useState<
    GradingPeriodKey[]
  >([]);

  const detailQuery = useCachedQuery(
    api,
    'getTeachingAssignmentDetail',
    selectedAssignmentId ? [token, selectedAssignmentId] : null,
    {
      loadingTitle: 'กำลังโหลดรายงานคะแนน...',
      refreshTitle: 'กำลังรีเฟรชรายงานคะแนน...',
      refreshSuccessToast: 'อัปเดตรายงานคะแนนล่าสุดแล้ว',
      errorFallback: 'โหลดรายงานคะแนนไม่สำเร็จ',
      onData: (nextDetail, { source }) => {
        const visibleKeys = nextDetail.assignment.visiblePeriods.map(
          (p) => p.periodKey,
        );
        if (source === 'cache') {
          setSelectedPeriodKeys((prev) =>
            prev.length > 0 ? prev : visibleKeys,
          );
        } else {
          setSelectedPeriodKeys(visibleKeys);
        }
      },
    },
  );

  const detail = detailQuery.data ?? null;
  const loading = assignmentsLoading || detailQuery.loading;
  const refreshing = detailQuery.refreshing;
  const errorMessage = detailQuery.error ?? assignmentsError ?? termsError;
  const loadDetail = detailQuery.reload;

  const handleManualRefresh = async () => {
    await reloadTerms();
    if (selectedAssignmentId) {
      await loadDetail({ manual: true });
      return;
    }
    await reloadAssignments({ manual: true });
  };

  const togglePeriod = (periodKey: GradingPeriodKey) => {
    setSelectedPeriodKeys((prev) =>
      prev.includes(periodKey)
        ? prev.filter((k) => k !== periodKey)
        : [...prev, periodKey],
    );
  };

  const visiblePeriods = detail?.assignment.visiblePeriods ?? [];
  const activeColumns = visiblePeriods.filter((p) =>
    selectedPeriodKeys.includes(p.periodKey),
  );
  const activeKeys = activeColumns.map((c) => c.periodKey);
  const selectedMaxSum = activeColumns.reduce((sum, p) => sum + p.maxScore, 0);
  const printDateText = formatThaiPrintDate();

  return (
    <div className="stack">
      <section className="card no-print">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>รายงานคะแนนรายวิชาที่สอน</h3>
            <RefreshingPill visible={refreshing} />
          </div>
          <div className="row-actions" style={{ alignItems: 'flex-end' }}>
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => {
                  setSelectedTermId(e.target.value);
                  setSelectedAssignmentId('');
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
                onChange={(e) => setSelectedAssignmentId(e.target.value)}
                disabled={assignments.length === 0}
              >
                {assignments.length === 0 ? (
                  <option value="">-- ยังไม่มีรายวิชาที่สอน --</option>
                ) : (
                  <>
                    <option value="">-- กรุณาเลือกรายวิชาที่สอน --</option>
                    {assignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.subjectCode} {a.subjectName} ({a.gradeLevel}/{a.room})
                      </option>
                    ))}
                  </>
                )}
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

        {detail && visiblePeriods.length > 0 && (
          <div className="stack" style={{ marginTop: '0.75rem' }}>
            <div className="row-between">
              <div className="row-actions">
                <button
                  type="button"
                  className={mode === 'class' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setMode('class')}
                >
                  โหมดสรุปทั้งห้อง
                </button>
                <button
                  type="button"
                  className={mode === 'slips' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setMode('slips')}
                >
                  โหมดใบแจ้งรายบุคคล
                </button>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => window.print()}
              >
                สั่งพิมพ์ / บันทึก PDF
              </button>
            </div>

            <PeriodFilterBar
              visiblePeriodKeys={visiblePeriods.map((p) => p.periodKey)}
              selectedPeriodKeys={selectedPeriodKeys}
              onTogglePeriod={togglePeriod}
            />
          </div>
        )}
      </section>

      {loading && !detail ? (
        <LoadingCard message="กำลังโหลดรายงานคะแนน..." />
      ) : assignments.length === 0 ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีรายวิชาที่สอนสำหรับออกรายงาน</p>
        </section>
      ) : !detail ? (
        <section className="card">
          <p className="subtitle">กรุณาเลือกรายวิชาที่สอนเพื่อโหลดรายงานคะแนน</p>
        </section>
      ) : visiblePeriods.length === 0 ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีช่วงคะแนนที่เปิดให้แสดงผล</p>
        </section>
      ) : mode === 'class' ? (
        <section className="card paper-canvas print-area">
          <div className="report-header">
            <SchoolBrandBlock
              schoolProfile={schoolProfile}
              containerClassName="report-school-banner"
              logoClassName="school-logo-print"
              nameClassName="school-name-title"
            />
            <h3>
              รายงานผลคะแนนทั้งห้อง: {detail.assignment.subjectCode}{' '}
              {detail.assignment.subjectName}
            </h3>
            <p className="subtitle">
              ชั้น {detail.assignment.gradeLevel}/{detail.assignment.room} | ภาคเรียน{' '}
              {detail.term.displayLabel} | ครูผู้สอน: {detail.assignment.teacherName}{' '}
              | วันที่พิมพ์: {printDateText}
            </p>
          </div>

          <table className="data-table">
            <thead>
              <tr>
                <th>เลขที่</th>
                <th>รหัสนักเรียน</th>
                <th>ชื่อ-นามสกุล</th>
                {activeColumns.map((p) => (
                  <th key={p.periodKey}>
                    {GRADING_PERIOD_LABELS[p.periodKey]} ({p.maxScore})
                  </th>
                ))}
                <th>รวม ({selectedMaxSum})</th>
              </tr>
            </thead>
            <tbody>
              {detail.students.map((student) => {
                const { total } = sumVisibleScores(student.scores, activeKeys);
                return (
                  <tr key={student.studentId}>
                    <td>{student.seatNumber}</td>
                    <td>{student.studentCode}</td>
                    <td>{student.fullName}</td>
                    {activeColumns.map((col) => (
                      <td key={col.periodKey}>
                        {formatSimpleScore(student.scores[col.periodKey])}
                      </td>
                    ))}
                    <td>{total ?? '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="paper-canvas slips-grid print-area">
          {detail.students.map((student) => {
            const { total } = sumVisibleScores(student.scores, activeKeys);
            return (
              <article key={student.studentId} className="slip-card">
                <div className="slip-school-header">
                  <SchoolLogoImg
                    logoDataUrl={schoolProfile.logoDataUrl}
                    className="school-logo-sm"
                  />
                  <div>
                    {schoolProfile.schoolName && (
                      <div className="slip-school-name">
                        {schoolProfile.schoolName}
                      </div>
                    )}
                    <h4>ใบแจ้งผลคะแนนรายบุคคล</h4>
                  </div>
                </div>
                <p className="slip-meta">
                  วิชา {detail.assignment.subjectCode}{' '}
                  {detail.assignment.subjectName} ({detail.assignment.gradeLevel}/
                  {detail.assignment.room}) — ภาคเรียน {detail.term.displayLabel}
                </p>
                <p className="slip-meta">
                  เลขที่ {student.seatNumber} | รหัส {student.studentCode} |{' '}
                  <strong>{student.fullName}</strong>
                </p>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>ช่วงคะแนน</th>
                      <th>เต็ม</th>
                      <th>ที่ได้</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeColumns.map((col) => (
                      <tr key={col.periodKey}>
                        <td>{GRADING_PERIOD_LABELS[col.periodKey]}</td>
                        <td>{col.maxScore}</td>
                        <td>{formatSimpleScore(student.scores[col.periodKey])}</td>
                      </tr>
                    ))}
                    <tr>
                      <td>
                        <strong>รวมช่วงที่แสดง</strong>
                      </td>
                      <td>
                        <strong>{selectedMaxSum}</strong>
                      </td>
                      <td>
                        <strong>{total ?? '-'}</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="slip-signatures">
                  <span>ลงชื่อครูผู้สอน: ....................................</span>
                  <span>ลงชื่อผู้ปกครอง: ....................................</span>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
