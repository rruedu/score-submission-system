import {
  GRADING_PERIOD_LABELS,
  type GradingPeriodKey,
  type RoomScoreReportData,
  type RoomScoreReportStudent,
  type SchoolProfile,
} from '@shared/index.js';
import {
  formatPeriodScoreCell,
  formatTotalScoreCell,
} from '../../utils/scoreSummary.js';
import { SchoolBrandBlock } from '../SchoolBrandHeader.js';
import { BLANK_SIGNATURE_LINE } from './useRoomAdvisors.js';

export type StudentReportDensity = 'normal' | 'compact' | 'dense';

export function resolveStudentReportDensity(
  assignmentCount: number,
): StudentReportDensity {
  if (assignmentCount >= 16) {
    return 'dense';
  }
  if (assignmentCount >= 11) {
    return 'compact';
  }
  return 'normal';
}

export interface SignatureSlotDisplay {
  displayName: string;
  roleLabel: string;
  signatureDataUrl?: string | null;
  dateLine?: string;
}

export function SignatureBox({
  displayName,
  roleLabel,
  signatureDataUrl,
  dateLine,
}: SignatureSlotDisplay) {
  return (
    <div className="signature-box">
      <div className="signature-line-wrap">
        {signatureDataUrl && (
          <img
            src={signatureDataUrl}
            alt={`ลายเซ็น ${displayName}`}
            className="signature-stamp-img"
          />
        )}
        <div className="signature-line">ลงชื่อ {BLANK_SIGNATURE_LINE}</div>
      </div>
      <div className="signature-name">({displayName})</div>
      <div className="signature-role">{roleLabel}</div>
      {dateLine && <div className="signature-date">{dateLine}</div>}
    </div>
  );
}

interface StudentScoreReportPageProps {
  report: RoomScoreReportData;
  student: RoomScoreReportStudent;
  activePeriodKeys: readonly GradingPeriodKey[];
  schoolProfile: SchoolProfile;
  printDateText: string;
  signatureSlots: readonly SignatureSlotDisplay[];
}

export function StudentScoreReportPage({
  report,
  student,
  activePeriodKeys,
  schoolProfile,
  printDateText,
  signatureSlots,
}: StudentScoreReportPageProps) {
  const enrolledAssignments = report.assignments.filter(
    (assignment) =>
      assignment.enrolledStudentIds === null ||
      assignment.enrolledStudentIds.includes(student.studentId),
  );
  const density = resolveStudentReportDensity(enrolledAssignments.length);
  const densityClass =
    density === 'normal' ? '' : ` student-report-${density}`;

  return (
    <article
      className={`paper-canvas student-report-page${densityClass}`}
      data-density={density}
    >
      <header className="student-report-header">
        <SchoolBrandBlock
          schoolProfile={schoolProfile}
          containerClassName="student-report-school-banner"
          logoClassName="student-report-logo"
          nameClassName="school-name-title"
        />
        <h3 className="student-report-title">ใบแจ้งผลคะแนนรายบุคคล</h3>
        <div className="student-report-meta">
          <div>
            <strong>ภาคเรียน:</strong> {report.term.displayLabel} |{' '}
            <strong>ระดับชั้น/ห้อง:</strong> {report.gradeLevel}/{report.room} |{' '}
            <strong>วันที่พิมพ์:</strong> {printDateText}
          </div>
          <div>
            <strong>เลขที่:</strong> {student.seatNumber} |{' '}
            <strong>รหัสนักเรียน:</strong> {student.studentCode} |{' '}
            <strong>ชื่อ-นามสกุล:</strong> {student.fullName}
          </div>
        </div>
      </header>

      <table className="data-table student-report-table">
        <thead>
          <tr>
            <th>รหัสวิชา</th>
            <th>ชื่อวิชา</th>
            <th>ครูผู้สอน</th>
            {activePeriodKeys.map((pk) => (
              <th key={pk} className="score-col">
                {GRADING_PERIOD_LABELS[pk]}
              </th>
            ))}
            <th className="score-col">รวม</th>
          </tr>
        </thead>
        <tbody>
          {enrolledAssignments.map((assignment) => {
            const studentScores =
              assignment.scoresByStudentId[student.studentId] ?? {};
            const totalCell = formatTotalScoreCell(
              studentScores,
              assignment.maxScores,
              activePeriodKeys,
            );
            return (
              <tr key={assignment.assignmentId}>
                <td>{assignment.subjectCode}</td>
                <td>{assignment.subjectName}</td>
                <td>{assignment.teacherName}</td>
                {activePeriodKeys.map((pk) => {
                  const cell = formatPeriodScoreCell(
                    studentScores[pk],
                    assignment.maxScores[pk],
                  );
                  return (
                    <td
                      key={pk}
                      className={
                        cell.isBelowHalf
                          ? 'score-col score-below-half'
                          : 'score-col'
                      }
                    >
                      {cell.text}
                    </td>
                  );
                })}
                <td
                  className={
                    totalCell.isBelowHalf
                      ? 'score-col score-below-half'
                      : 'score-col'
                  }
                >
                  <strong>{totalCell.text}</strong>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="student-report-note">
        หมายเหตุ: เอกสารนี้จัดทำขึ้นเพื่อแจ้งผลการเก็บคะแนนระหว่างภาคเรียนให้แก่นักเรียนและผู้ปกครองรับทราบ ไม่ใช่เอกสารแสดงผลการเรียน (ปพ.1)
      </p>

      <section className="student-report-signatures" aria-label="ส่วนลงนาม">
        {signatureSlots.map((slot, idx) => (
          <SignatureBox key={`${slot.roleLabel}-${idx}`} {...slot} />
        ))}
      </section>
    </article>
  );
}
