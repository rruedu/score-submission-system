import { useEffect, useState } from 'react';
import {
  GRADING_PERIOD_LABELS,
  type AcademicTerm,
  type ApiClient,
  type GradingPeriodKey,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import { getErrorMessage } from '../errors.js';

interface ScoreReportViewProps {
  api: ApiClient;
  token: string;
  initialAssignmentId?: string;
}

type ReportMode = 'class' | 'slips';

function formatReportScore(value: number | null | undefined): string {
  return value === null || value === undefined ? '-' : String(value);
}

export function ScoreReportView({
  api,
  token,
  initialAssignmentId,
}: ScoreReportViewProps) {
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [assignments, setAssignments] = useState<TeachingAssignmentSummary[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState(
    initialAssignmentId ?? '',
  );
  const [detail, setDetail] = useState<TeachingAssignmentDetail | null>(null);
  const [mode, setMode] = useState<ReportMode>('class');
  const [selectedPeriodKeys, setSelectedPeriodKeys] = useState<
    GradingPeriodKey[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
        if (!list.some((a) => a.id === selectedAssignmentId)) {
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

  useEffect(() => {
    if (!selectedAssignmentId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    api
      .getTeachingAssignmentDetail(token, selectedAssignmentId)
      .then((nextDetail) => {
        if (cancelled) {
          return;
        }
        setDetail(nextDetail);
        setSelectedPeriodKeys(
          nextDetail.assignment.visiblePeriods.map((p) => p.periodKey),
        );
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(getErrorMessage(error, 'โหลดรายงานคะแนนไม่สำเร็จ'));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, token, selectedAssignmentId]);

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
  const selectedMaxSum = activeColumns.reduce((sum, p) => sum + p.maxScore, 0);
  const printDateText = new Date().toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="stack">
      <section className="card no-print">
        <div className="row-between">
          <h2>พิมพ์รายงานคะแนน</h2>
          <div className="row-actions">
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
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

            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <span>เลือกช่วงคะแนนที่แสดง:</span>
              {visiblePeriods.map((p) => (
                <label key={p.periodKey} className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={selectedPeriodKeys.includes(p.periodKey)}
                    onChange={() => togglePeriod(p.periodKey)}
                  />
                  <span>{GRADING_PERIOD_LABELS[p.periodKey]}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </section>

      {loading ? (
        <section className="card">
          <p>กำลังโหลดรายงานคะแนน...</p>
        </section>
      ) : !detail ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีรายวิชาที่สอนสำหรับออกรายงาน</p>
        </section>
      ) : visiblePeriods.length === 0 ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีช่วงคะแนนที่เปิดให้แสดงผล</p>
        </section>
      ) : mode === 'class' ? (
        <section className="card print-area">
          <div className="report-header">
            <h3>
              รายงานผลคะแนนรวมทั้งห้อง: {detail.assignment.subjectCode}{' '}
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
                let total = 0;
                let hasAny = false;
                for (const col of activeColumns) {
                  const val = student.scores[col.periodKey];
                  if (val !== null && val !== undefined) {
                    total += val;
                    hasAny = true;
                  }
                }
                return (
                  <tr key={student.studentId}>
                    <td>{student.seatNumber}</td>
                    <td>{student.studentCode}</td>
                    <td>{student.fullName}</td>
                    {activeColumns.map((col) => (
                      <td key={col.periodKey}>
                        {formatReportScore(student.scores[col.periodKey])}
                      </td>
                    ))}
                    <td>{hasAny ? Number(total.toFixed(2)) : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="slips-grid print-area">
          {detail.students.map((student) => {
            let total = 0;
            let hasAny = false;
            for (const col of activeColumns) {
              const val = student.scores[col.periodKey];
              if (val !== null && val !== undefined) {
                total += val;
                hasAny = true;
              }
            }
            return (
              <article key={student.studentId} className="slip-card">
                <h4>ใบแจ้งผลคะแนนรายบุคคล</h4>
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
                        <td>{formatReportScore(student.scores[col.periodKey])}</td>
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
                        <strong>
                          {hasAny ? Number(total.toFixed(2)) : '-'}
                        </strong>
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
