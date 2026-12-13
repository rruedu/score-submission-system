import { useEffect, useState } from 'react';
import {
  ApiError,
  GRADING_PERIOD_LABELS,
  type ApiClient,
  type AuthenticatedStudent,
  type SchoolProfile,
  type StudentPeriodScoreCell,
  type StudentScoreViewData,
} from '@shared/index.js';
import { getErrorMessage } from '../app/errors.js';
import { PrinterIcon } from '../app/Icons.js';
import { SchoolBrandBlock } from '../app/SchoolBrandHeader.js';
import { formatThaiPrintDate } from '../utils/scoreSummary.js';

interface StudentScoreViewProps {
  api: ApiClient;
  token: string;
  initialStudent: AuthenticatedStudent;
  schoolProfile: SchoolProfile;
  onSessionExpired?: () => void;
}

function renderPeriodCellContent(cell: StudentPeriodScoreCell | undefined) {
  if (!cell || cell.status === 'pending') {
    return <span className="badge badge-muted">รอครูส่งคะแนน</span>;
  }
  if (cell.value === null) {
    return <span className="student-score-blank">-</span>;
  }
  return (
    <span className="student-score-cell-inner">
      <span className="student-score-value">
        {cell.value} / {cell.maxScore}
      </span>
      {cell.isBelowHalf && (
        <span className="badge badge-below-half">ต่ำกว่าครึ่ง</span>
      )}
    </span>
  );
}

function formatReleasedTotal(
  earnedTotal: number | null,
  maxTotal: number,
): string {
  if (maxTotal <= 0) {
    return '-';
  }
  if (earnedTotal === null) {
    return `- / ${maxTotal}`;
  }
  return `${earnedTotal} / ${maxTotal}`;
}

export function StudentScoreView({
  api,
  token,
  initialStudent,
  schoolProfile,
  onSessionExpired,
}: StudentScoreViewProps) {
  const [selectedTermId, setSelectedTermId] = useState(initialStudent.termId);
  const [scoreView, setScoreView] = useState<StudentScoreViewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);

    api
      .studentGetScoreView({ token, termId: selectedTermId })
      .then((data) => {
        if (!cancelled) {
          setScoreView(data);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (
          error instanceof ApiError &&
          (error.code === 'UNAUTHORIZED' || error.code === 'ACCOUNT_DISABLED')
        ) {
          onSessionExpired?.();
          return;
        }
        setErrorMessage(
          getErrorMessage(error, 'ไม่สามารถโหลดผลคะแนนได้ กรุณาลองใหม่'),
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, token, selectedTermId, onSessionExpired]);

  const activeScoreView =
    scoreView && scoreView.selectedTerm.termId === selectedTermId
      ? scoreView
      : null;
  const student = activeScoreView?.student ?? initialStudent;
  const availableTerms = scoreView?.availableTerms ?? [
    {
      termId: initialStudent.termId,
      displayLabel: initialStudent.termDisplayLabel,
      isActive: true,
    },
  ];
  const releasedPeriodKeys = activeScoreView?.releasedPeriodKeys ?? [];
  const assignments = activeScoreView?.assignments ?? [];
  const canPrintSummary = Boolean(activeScoreView && releasedPeriodKeys.length > 0);
  const printDateText = formatThaiPrintDate();

  return (
    <div className="stack">
      <section className="card student-identity-card">
        {canPrintSummary && activeScoreView && (
          <div
            className="student-print-header print-only"
            role="region"
            aria-label="หัวเอกสารสรุปผลคะแนน"
          >
            <SchoolBrandBlock
              schoolProfile={schoolProfile}
              containerClassName="student-report-school-banner"
              logoClassName="student-report-logo"
              nameClassName="school-name-title"
            />
            <h2 className="student-print-title">สรุปผลคะแนนออนไลน์</h2>
            <p className="student-print-meta">
              ภาคเรียน {activeScoreView.selectedTerm.displayLabel} · วันที่พิมพ์{' '}
              {printDateText}
            </p>
          </div>
        )}

        <div className="row-between" style={{ gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h1 className="section-title" style={{ marginBottom: '0.25rem' }}>
              {student.fullName}
            </h1>
            <p className="subtitle" style={{ margin: 0 }}>
              รหัสนักเรียน {student.studentCode} · ชั้น {student.gradeLevel}/
              {student.room} · เลขที่ {student.seatNumber}
            </p>
          </div>
          <div
            className="row-actions no-print"
            style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}
          >
            <label className="field" style={{ minWidth: '170px' }}>
              <span>ภาคเรียน</span>
              <select
                aria-label="เลือกภาคเรียน"
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                disabled={loading}
              >
                {availableTerms.map((term) => (
                  <option key={term.termId} value={term.termId}>
                    {term.displayLabel}
                    {term.isActive ? ' (ปัจจุบัน)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {canPrintSummary && (
              <button
                type="button"
                className="btn-primary btn-compact"
                onClick={() => window.print()}
              >
                <PrinterIcon className="ui-icon-sm" />
                <span>พิมพ์ / บันทึก PDF</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {loading && !activeScoreView ? (
        <section className="card">
          <p className="subtitle" style={{ margin: 0 }}>
            กำลังโหลดผลคะแนน...
          </p>
        </section>
      ) : activeScoreView && releasedPeriodKeys.length === 0 ? (
        <section className="card student-empty-release-card">
          <h2 className="section-title">
            ยังไม่มีการประกาศผลคะแนนในภาคเรียนนี้
          </h2>
          <p className="subtitle" style={{ marginBottom: 0 }}>
            หากต้องการตรวจสอบผลคะแนนย้อนหลัง สามารถเลือกภาคเรียนก่อนหน้าได้จากตัวเลือกด้านบน
          </p>
        </section>
      ) : activeScoreView && assignments.length === 0 ? (
        <article className="card student-score-document">
          <p className="subtitle" style={{ margin: 0 }}>
            ยังไม่มีรายวิชาที่สอนในห้องเรียนนี้สำหรับภาคเรียนที่เลือก
          </p>
          <footer className="student-print-footer">
            เอกสารตรวจสอบผลคะแนนออนไลน์ (ไม่เป็นทางการ)
          </footer>
        </article>
      ) : activeScoreView ? (
        <article className="card student-score-document">
          <div style={{ marginBottom: '0.85rem' }}>
            <h2 className="section-title" style={{ marginBottom: '0.15rem' }}>
              ผลคะแนนภาคเรียน {activeScoreView.selectedTerm.displayLabel}
            </h2>
            <p className="subtitle no-print" style={{ margin: 0, fontSize: '0.88rem' }}>
              แสดงเฉพาะช่วงคะแนนที่เปิดประกาศผลและรายวิชาที่ครูยืนยันส่งแล้ว
            </p>
          </div>

          <div className="table-scroll">
            <table className="data-table student-score-table">
              <thead>
                <tr>
                  <th>รายวิชา</th>
                  <th>ครูผู้สอน</th>
                  {releasedPeriodKeys.map((periodKey) => (
                    <th key={periodKey}>{GRADING_PERIOD_LABELS[periodKey]}</th>
                  ))}
                  <th>รวมช่วงที่ประกาศ</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((assignment) => (
                  <tr
                    key={assignment.assignmentId}
                    className={
                      assignment.hasBelowHalf
                        ? 'student-assignment-row-alert'
                        : undefined
                    }
                  >
                    <td
                      data-label="รายวิชา"
                      className="student-assignment-title-cell"
                    >
                      <div className="student-assignment-title">
                        <span>
                          <span className="student-assignment-code">
                            {assignment.subjectCode}
                          </span>{' '}
                          <strong>{assignment.subjectName}</strong>
                        </span>
                        {assignment.hasBelowHalf && (
                          <span className="badge badge-below-half student-mobile-assignment-flag">
                            ต่ำกว่าครึ่ง
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="ครูผู้สอน">
                      {assignment.teacherName || '-'}
                    </td>
                    {releasedPeriodKeys.map((periodKey) => {
                      const cell = assignment.periods[periodKey];
                      const isBelowHalf =
                        cell?.status === 'submitted' && cell.isBelowHalf;
                      return (
                        <td
                          key={periodKey}
                          data-label={GRADING_PERIOD_LABELS[periodKey]}
                          data-below-half={isBelowHalf ? 'true' : undefined}
                          className={
                            isBelowHalf
                              ? 'student-score-cell-below-half'
                              : undefined
                          }
                        >
                          {renderPeriodCellContent(cell)}
                        </td>
                      );
                    })}
                    <td
                      data-label="รวมช่วงที่ประกาศ"
                      className="student-score-total-cell"
                    >
                      <strong>
                        {formatReleasedTotal(
                          assignment.releasedEarnedTotal,
                          assignment.releasedMaxTotal,
                        )}
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="student-print-footer">
            เอกสารตรวจสอบผลคะแนนออนไลน์ (ไม่เป็นทางการ)
          </footer>
        </article>
      ) : null}
    </div>
  );
}
