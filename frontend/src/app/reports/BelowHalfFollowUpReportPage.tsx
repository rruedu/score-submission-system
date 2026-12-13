import {
  GRADING_PERIOD_LABELS,
  type GradingPeriodKey,
  type RoomScoreReportData,
  type SchoolProfile,
} from '@shared/index.js';
import type {
  FollowUpPeriodIssue,
  RoomFollowUpSummary,
} from '../../utils/followUpReport.js';
import { SchoolBrandBlock } from '../SchoolBrandHeader.js';
import {
  SignatureBox,
  type SignatureSlotDisplay,
} from './StudentScoreReportPage.js';

export type FollowUpGroupMode = 'student' | 'subject';

interface BelowHalfFollowUpReportPageProps {
  report: RoomScoreReportData;
  summary: RoomFollowUpSummary;
  activePeriodKeys: readonly GradingPeriodKey[];
  groupMode: FollowUpGroupMode;
  includeMissing: boolean;
  schoolProfile: SchoolProfile;
  printDateText: string;
  signatureSlots: readonly SignatureSlotDisplay[];
}

function IssueChip({ issue }: { issue: FollowUpPeriodIssue }) {
  return (
    <span
      className={
        issue.kind === 'below_half'
          ? 'follow-up-issue-chip follow-up-issue-below-half'
          : 'follow-up-issue-chip follow-up-issue-missing'
      }
    >
      {issue.periodLabel}: {issue.displayText}
    </span>
  );
}

export function BelowHalfFollowUpReportPage({
  report,
  summary,
  activePeriodKeys,
  groupMode,
  includeMissing,
  schoolProfile,
  printDateText,
  signatureSlots,
}: BelowHalfFollowUpReportPageProps) {
  const checkedPeriodLabels = activePeriodKeys
    .map((pk) => GRADING_PERIOD_LABELS[pk])
    .join(', ');

  return (
    <article className="paper-canvas student-report-page follow-up-report-page">
      <header className="student-report-header">
        <SchoolBrandBlock
          schoolProfile={schoolProfile}
          containerClassName="student-report-school-banner"
          logoClassName="student-report-logo"
          nameClassName="school-name-title"
        />
        <h3 className="student-report-title">
          รายงานติดตามนักเรียนคะแนนไม่ผ่านครึ่ง
          {includeMissing ? ' (รวมช่องที่ยังไม่กรอก)' : ''}
        </h3>
        <div className="student-report-meta">
          <div>
            <strong>ภาคเรียน:</strong> {report.term.displayLabel} |{' '}
            <strong>ระดับชั้น/ห้อง:</strong> {report.gradeLevel}/{report.room} |{' '}
            <strong>วันที่พิมพ์:</strong> {printDateText}
          </div>
          <div>
            <strong>ช่วงคะแนนที่ตรวจสอบ:</strong> {checkedPeriodLabels} |{' '}
            <strong>รูปแบบ:</strong>{' '}
            {groupMode === 'student' ? 'เรียงตามรายชื่อนักเรียน' : 'เรียงตามรายวิชา'}
          </div>
        </div>
      </header>

      <div
        className="follow-up-summary-strip"
        data-testid="follow-up-summary-strip"
      >
        <span>
          นักเรียนทั้งหมด <strong>{summary.totalStudentCount}</strong> คน
        </span>
        <span>
          ต้องติดตาม <strong>{summary.flaggedStudentCount}</strong> คน
        </span>
        <span>
          ผ่านเกณฑ์ครบทุกช่อง <strong>{summary.passedAllStudentCount}</strong> คน
        </span>
        <span>
          ช่องต่ำกว่าครึ่ง <strong>{summary.belowHalfIssueCount}</strong> ช่อง
        </span>
        {includeMissing && (
          <span>
            ยังไม่กรอก <strong>{summary.missingIssueCount}</strong> ช่อง
          </span>
        )}
      </div>

      {summary.flaggedStudentCount === 0 ? (
        <div className="alert alert-success" role="status">
          นักเรียนทุกคนในห้องผ่านเกณฑ์ครึ่งหนึ่งทุกช่วงที่เลือก
          {includeMissing ? ' และมีคะแนนครบทุกช่องแล้ว' : ''}
        </div>
      ) : groupMode === 'student' ? (
        <table className="data-table student-report-table">
          <thead>
            <tr>
              <th style={{ width: '56px' }}>เลขที่</th>
              <th style={{ width: '185px' }}>รหัส / ชื่อ-นามสกุล</th>
              <th>รายวิชาและช่วงคะแนนที่ต้องติดตาม</th>
              <th style={{ width: '74px' }} className="score-col">
                จำนวนช่อง
              </th>
              <th style={{ width: '140px' }}>หมายเหตุ / ผลติดตาม</th>
            </tr>
          </thead>
          <tbody>
            {summary.byStudent.map((row) => (
              <tr key={row.student.studentId}>
                <td>{row.student.seatNumber}</td>
                <td>
                  <div>
                    <strong>{row.student.fullName}</strong>
                  </div>
                  <div className="subtitle">{row.student.studentCode}</div>
                </td>
                <td>
                  <div className="follow-up-issue-list">
                    {row.subjects.map((subj) => (
                      <div key={subj.assignmentId} className="follow-up-subject-line">
                        <strong>
                          {subj.subjectCode} {subj.subjectName}
                        </strong>{' '}
                        <span className="subtitle">({subj.teacherName})</span>
                        <div className="follow-up-chip-row">
                          {subj.issues.map((issue) => (
                            <IssueChip key={issue.periodKey} issue={issue} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </td>
                <td className="score-col">
                  <strong>{row.totalIssueCount}</strong>
                </td>
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="stack" style={{ gap: '0.85rem' }}>
          {summary.bySubject.map((group) => (
            <section
              key={group.assignmentId}
              className="follow-up-subject-section"
            >
              <div className="follow-up-subject-heading">
                <strong>
                  {group.subjectCode} {group.subjectName}
                </strong>{' '}
                — ครูผู้สอน: {group.teacherName} (ต้องติดตาม{' '}
                {group.students.length} คน / {group.totalIssueCount} ช่อง)
              </div>
              <table className="data-table student-report-table">
                <thead>
                  <tr>
                    <th style={{ width: '56px' }}>เลขที่</th>
                    <th style={{ width: '190px' }}>รหัส / ชื่อ-นามสกุล</th>
                    <th>ช่วงคะแนนที่ต้องติดตาม</th>
                    <th style={{ width: '145px' }}>หมายเหตุ / ผลติดตาม</th>
                  </tr>
                </thead>
                <tbody>
                  {group.students.map((entry) => (
                    <tr key={entry.student.studentId}>
                      <td>{entry.student.seatNumber}</td>
                      <td>
                        <div>
                          <strong>{entry.student.fullName}</strong>
                        </div>
                        <div className="subtitle">
                          {entry.student.studentCode}
                        </div>
                      </td>
                      <td>
                        <div className="follow-up-chip-row">
                          {entry.issues.map((issue) => (
                            <IssueChip key={issue.periodKey} issue={issue} />
                          ))}
                        </div>
                      </td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}

      <p className="student-report-note">
        หมายเหตุ: เกณฑ์คะแนนไม่ผ่านครึ่งคำนวณจากคะแนนที่ได้น้อยกว่าครึ่งหนึ่งของคะแนนเต็มในแต่ละช่วงคะแนน เอกสารนี้ใช้สำหรับครูที่ปรึกษาและครูผู้สอนติดตามช่วยเหลือนักเรียน
      </p>

      <section
        className="student-report-signatures follow-up-signatures-3"
        aria-label="ส่วนลงนามรายงานติดตาม"
      >
        {signatureSlots.map((slot, idx) => (
          <SignatureBox key={`${slot.roleLabel}-${idx}`} {...slot} />
        ))}
      </section>
    </article>
  );
}
