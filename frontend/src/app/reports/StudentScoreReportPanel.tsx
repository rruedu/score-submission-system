import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  type ApiClient,
  type GradingPeriodKey,
  type RoomOption,
  type SchoolProfile,
} from '@shared/index.js';
import { buildRoomFollowUpSummary } from '../../utils/followUpReport.js';
import { runWithPopup } from '../../utils/popup.js';
import {
  formatRoomKey,
  formatThaiPrintDate,
  parseRoomKey,
} from '../../utils/scoreSummary.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery } from '../useCachedQuery.js';
import {
  BelowHalfFollowUpReportPage,
  type FollowUpGroupMode,
} from './BelowHalfFollowUpReportPage.js';
import { AdvisorPickerField, PeriodFilterBar } from './ReportControls.js';
import {
  StudentScoreReportPage,
  type SignatureSlotDisplay,
} from './StudentScoreReportPage.js';
import { BLANK_SIGNATURE_LINE, useRoomAdvisors } from './useRoomAdvisors.js';

interface StudentScoreReportPanelProps {
  api: ApiClient;
  token: string;
  schoolProfile: SchoolProfile;
}

export function StudentScoreReportPanel({
  api,
  token,
  schoolProfile,
}: StudentScoreReportPanelProps) {
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  } = useAcademicTerms(api, token);

  const [selectedRoomKey, setSelectedRoomKey] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedPeriodKeys, setSelectedPeriodKeys] = useState<
    GradingPeriodKey[]
  >([]);
  const [showElectronicSignatures, setShowElectronicSignatures] =
    useState(true);
  const [reportMode, setReportMode] = useState<'individual' | 'followup'>(
    'individual',
  );
  const [followUpGroupMode, setFollowUpGroupMode] =
    useState<FollowUpGroupMode>('student');
  const [includeMissingInFollowUp, setIncludeMissingInFollowUp] =
    useState(false);

  const parsedRoom = useMemo(
    () => parseRoomKey(selectedRoomKey),
    [selectedRoomKey],
  );

  const signaturesQuery = useCachedQuery(
    api,
    'getSignatureDirectory',
    parsedRoom ? [token] : null,
    {
      silent: true,
      errorFallback: 'โหลดลายเซ็นอิเล็กทรอนิกส์ไม่สำเร็จ',
    },
  );
  const signatureDir = signaturesQuery.data ?? null;

  const reconcileRoomSelection = (list: RoomOption[]) => {
    if (list.length === 0) {
      setSelectedRoomKey('');
      return;
    }
    setSelectedRoomKey((prev) =>
      prev && list.some((r) => formatRoomKey(r.gradeLevel, r.room) === prev)
        ? prev
        : '',
    );
  };

  const roomsQuery = useCachedQuery(
    api,
    'listAvailableRooms',
    !termsLoading && selectedTermId ? [token, selectedTermId] : null,
    {
      loadingTitle: 'กำลังโหลดรายการห้องเรียน...',
      errorFallback: 'โหลดรายการห้องเรียนไม่สำเร็จ',
      onData: reconcileRoomSelection,
    },
  );
  const rooms = roomsQuery.data ?? [];

  useEffect(() => {
    if (!termsLoading && !selectedTermId) {
      setSelectedRoomKey('');
    }
  }, [termsLoading, selectedTermId]);

  const reportQuery = useCachedQuery(
    api,
    'getRoomScoreReport',
    selectedTermId && parsedRoom
      ? [
          {
            token,
            termId: selectedTermId,
            gradeLevel: parsedRoom.gradeLevel,
            room: parsedRoom.room,
          },
        ]
      : null,
    {
      loadingTitle: 'กำลังโหลดใบแจ้งผลคะแนนทั้งห้อง...',
      refreshTitle: 'กำลังรีเฟรชใบแจ้งผลคะแนน...',
      refreshSuccessToast: 'อัปเดตใบแจ้งผลคะแนนล่าสุดแล้ว',
      errorFallback: 'โหลดใบแจ้งผลคะแนนไม่สำเร็จ',
      onData: (nextReport, { source, manual }) => {
        setSelectedPeriodKeys((prev) => {
          if (source === 'cache' || manual) {
            const valid = prev.filter((k) =>
              nextReport.visiblePeriodKeys.includes(k),
            );
            return valid.length > 0 ? valid : nextReport.visiblePeriodKeys;
          }
          return nextReport.visiblePeriodKeys;
        });
        setSelectedStudentId((prev) =>
          prev && nextReport.students.some((s) => s.studentId === prev)
            ? prev
            : '',
        );
      },
    },
  );

  const selectedTerm = useMemo(
    () => terms.find((t) => t.id === selectedTermId) ?? null,
    [terms, selectedTermId],
  );
  const report = reportQuery.data ?? null;
  const isReadOnlyTerm = Boolean(
    report ? !report.term.isActive : selectedTerm && !selectedTerm.isActive,
  );
  const loading = roomsQuery.loading || reportQuery.loading;
  const refreshing = roomsQuery.refreshing || reportQuery.refreshing;
  const [advisorActionError, setAdvisorActionError] = useState<string | null>(
    null,
  );
  const [advisorStatusMessage, setAdvisorStatusMessage] = useState<
    string | null
  >(null);
  const errorMessage =
    advisorActionError ?? reportQuery.error ?? roomsQuery.error ?? termsError;

  const activeTeacherOptions = useMemo(
    () =>
      (signatureDir?.teachers ?? []).filter((t) => t.status === 'active'),
    [signatureDir],
  );

  const { advisors, advisor1, advisor2, updateAdvisors } = useRoomAdvisors(
    selectedTermId,
    selectedRoomKey,
    activeTeacherOptions,
    showElectronicSignatures,
    report?.advisors ?? null,
  );

  const handleSaveRoomAdvisors = async () => {
    if (!selectedTermId || !parsedRoom || isReadOnlyTerm) {
      return;
    }
    setAdvisorActionError(null);
    setAdvisorStatusMessage(null);
    const saved = await runWithPopup({
      loadingTitle: 'กำลังบันทึกครูที่ปรึกษาประจำห้อง...',
      successTitle: 'บันทึกครูที่ปรึกษาประจำห้องเรียบร้อยแล้ว',
      errorFallback: 'บันทึกครูที่ปรึกษาประจำห้องไม่สำเร็จ',
      onError: setAdvisorActionError,
      onSuccess: setAdvisorStatusMessage,
      task: () =>
        api.updateRoomAdvisors({
          token,
          termId: selectedTermId,
          gradeLevel: parsedRoom.gradeLevel,
          room: parsedRoom.room,
          ...advisors,
        }),
    });
    if (saved) {
      reportQuery.setData((prev) => (prev ? { ...prev, advisors: saved } : prev));
    }
  };

  const handleManualRefresh = async () => {
    if (parsedRoom) {
      await Promise.all([reloadTerms(), signaturesQuery.reload()]);
      await reportQuery.reload({ manual: true });
      return;
    }
    await reloadTerms();
    await roomsQuery.reload({ manual: true });
  };

  const togglePeriod = (periodKey: GradingPeriodKey) => {
    setSelectedPeriodKeys((prev) =>
      prev.includes(periodKey)
        ? prev.filter((k) => k !== periodKey)
        : [...prev, periodKey],
    );
  };

  const visiblePeriodKeys = report?.visiblePeriodKeys ?? [];
  const activePeriodKeys = useMemo(
    () => visiblePeriodKeys.filter((pk) => selectedPeriodKeys.includes(pk)),
    [visiblePeriodKeys, selectedPeriodKeys],
  );

  const targetStudents = useMemo(() => {
    if (!report) {
      return [];
    }
    if (!selectedStudentId) {
      return report.students;
    }
    return report.students.filter((s) => s.studentId === selectedStudentId);
  }, [report, selectedStudentId]);

  const unsubmittedAssignments = useMemo(() => {
    if (!report || activePeriodKeys.length === 0) {
      return [];
    }
    return report.assignments.filter((assignment) =>
      activePeriodKeys.some(
        (pk) => assignment.submissionStatuses[pk] !== 'submitted',
      ),
    );
  }, [report, activePeriodKeys]);

  const reportStudentCount =
    reportMode === 'followup'
      ? (report?.students.length ?? 0)
      : targetStudents.length;

  const canPrint = Boolean(
    report &&
      visiblePeriodKeys.length > 0 &&
      activePeriodKeys.length > 0 &&
      report.assignments.length > 0 &&
      reportStudentCount > 0,
  );

  const followUpSummary = useMemo(() => {
    if (!report || reportMode !== 'followup') {
      return null;
    }
    return buildRoomFollowUpSummary(report, report.students, activePeriodKeys, {
      includeMissing: includeMissingInFollowUp,
    });
  }, [
    report,
    reportMode,
    activePeriodKeys,
    includeMissingInFollowUp,
  ]);

  const printDateText = formatThaiPrintDate();
  const schoolSignatureSlots: SignatureSlotDisplay[] = [
    {
      displayName: advisor1.displayName,
      roleLabel: 'ครูที่ปรึกษา',
      signatureDataUrl: advisor1.signatureDataUrl,
    },
    {
      displayName: advisor2.displayName,
      roleLabel: 'ครูที่ปรึกษา',
      signatureDataUrl: advisor2.signatureDataUrl,
    },
    {
      displayName: schoolProfile.directorName.trim() || BLANK_SIGNATURE_LINE,
      roleLabel: schoolProfile.directorTitle.trim() || DEFAULT_DIRECTOR_TITLE,
      signatureDataUrl: showElectronicSignatures
        ? (signatureDir?.directorSignatureDataUrl ?? null)
        : null,
    },
  ];
  const signatureSlots: SignatureSlotDisplay[] = [
    ...schoolSignatureSlots,
    {
      displayName: BLANK_SIGNATURE_LINE,
      roleLabel: 'ผู้ปกครองนักเรียน',
      dateLine: 'วันที่รับทราบ ........ / ........ / ........',
    },
  ];

  return (
    <div className="stack">
      <section className="card no-print">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0 }}>
                ใบแจ้งผลคะแนนรายบุคคล (รวมทุกรายวิชา)
              </h3>
              <p className="subtitle" style={{ margin: '0.2rem 0 0 0' }}>
                เลือกห้องเรียนเพื่อพิมพ์คะแนนทุกรายวิชาของนักเรียนแต่ละคนสำหรับรายงานนักเรียนและผู้ปกครอง (1 คน ต่อ 1 หน้า A4)
              </p>
            </div>
            <RefreshingPill visible={refreshing} />
          </div>
          <div className="row-actions" style={{ alignItems: 'flex-end' }}>
            <RefreshButton
              onClick={() => void handleManualRefresh()}
              disabled={loading || refreshing}
            />
            <button
              type="button"
              className="btn-primary"
              disabled={!canPrint}
              onClick={() => window.print()}
            >
              สั่งพิมพ์ / บันทึก PDF
            </button>
          </div>
        </div>

        {errorMessage && (
          <div className="alert alert-error" role="alert">
            {errorMessage}
          </div>
        )}
        {advisorStatusMessage && (
          <div className="alert alert-success" role="status">
            {advisorStatusMessage}
          </div>
        )}

        <div className="grid-form" style={{ marginTop: '0.75rem' }}>
          <label className="field">
            <span>ภาคเรียน</span>
            <select
              value={selectedTermId}
              onChange={(e) => {
                setSelectedTermId(e.target.value);
                setSelectedRoomKey('');
                setSelectedStudentId('');
              }}
            >
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.displayLabel} {t.isActive ? '(ปัจจุบัน)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>ระดับชั้น / ห้องเรียน</span>
            <select
              value={selectedRoomKey}
              onChange={(e) => {
                setSelectedRoomKey(e.target.value);
                setSelectedStudentId('');
              }}
              disabled={rooms.length === 0}
            >
              {rooms.length === 0 ? (
                <option value="">-- ยังไม่มีห้องเรียนในภาคเรียนนี้ --</option>
              ) : (
                <>
                  <option value="">-- กรุณาเลือกห้องเรียน --</option>
                  {rooms.map((r) => {
                    const key = formatRoomKey(r.gradeLevel, r.room);
                    return (
                      <option key={key} value={key}>
                        {r.gradeLevel}/{r.room} ({r.activeStudentCount} คน)
                      </option>
                    );
                  })}
                </>
              )}
            </select>
          </label>

          <label className="field">
            <span>นักเรียนที่ต้องการพิมพ์</span>
            <select
              value={reportMode === 'followup' ? '' : selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              disabled={
                !report ||
                report.students.length === 0 ||
                reportMode === 'followup'
              }
            >
              <option value="">
                ทุกคนในห้อง ({report?.students.length ?? 0} คน)
              </option>
              {(report?.students ?? []).map((st) => (
                <option key={st.studentId} value={st.studentId}>
                  เลขที่ {st.seatNumber} — {st.fullName} ({st.studentCode})
                </option>
              ))}
            </select>
          </label>
        </div>

        {parsedRoom && (
          <>
            <div className="grid-form" style={{ marginTop: '0.75rem' }}>
              <AdvisorPickerField
                slotLabel="คนที่ 1"
                teacherId={advisor1.teacherId}
                manualName={advisor1.manualName}
                hasMissingSignatureWarning={advisor1.hasMissingSignatureWarning}
                activeTeachers={activeTeacherOptions}
                disabled={isReadOnlyTerm}
                onTeacherIdChange={(advisor1TeacherId) =>
                  updateAdvisors({ advisor1TeacherId })
                }
                onManualNameChange={(advisor1Name) =>
                  updateAdvisors({ advisor1Name })
                }
              />
              <AdvisorPickerField
                slotLabel="คนที่ 2"
                teacherId={advisor2.teacherId}
                manualName={advisor2.manualName}
                hasMissingSignatureWarning={advisor2.hasMissingSignatureWarning}
                activeTeachers={activeTeacherOptions}
                disabled={isReadOnlyTerm}
                onTeacherIdChange={(advisor2TeacherId) =>
                  updateAdvisors({ advisor2TeacherId })
                }
                onManualNameChange={(advisor2Name) =>
                  updateAdvisors({ advisor2Name })
                }
              />
            </div>

            <div
              className="row-between"
              style={{ flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}
            >
              <div className="row-actions" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={showElectronicSignatures}
                    onChange={(e) => setShowElectronicSignatures(e.target.checked)}
                  />
                  <span>แสดงลายเซ็นอิเล็กทรอนิกส์ (ครูที่ปรึกษาและผู้อำนวยการโรงเรียน)</span>
                </label>
                {showElectronicSignatures &&
                  signatureDir &&
                  !signatureDir.directorSignatureDataUrl && (
                    <span className="subtitle" style={{ fontSize: '0.85rem' }}>
                      (ยังไม่ได้ตั้งค่าลายเซ็นผู้อำนวยการในหน้าตั้งค่าโรงเรียน)
                    </span>
                  )}
              </div>
              {selectedTermId &&
                (isReadOnlyTerm ? (
                  <span className="subtitle" style={{ fontSize: '0.85rem' }}>
                    ภาคเรียนเก่า (อ่านอย่างเดียว)
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    onClick={() => void handleSaveRoomAdvisors()}
                  >
                    บันทึกครูที่ปรึกษาห้องนี้
                  </button>
                ))}
            </div>
          </>
        )}

        {report && visiblePeriodKeys.length > 0 && (
          <div className="stack" style={{ marginTop: '0.75rem', gap: '0.65rem' }}>
            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={
                  reportMode === 'individual' ? 'btn-primary' : 'btn-secondary'
                }
                onClick={() => setReportMode('individual')}
              >
                ใบแจ้งผลคะแนนรายบุคคล (A4 รายคน)
              </button>
              <button
                type="button"
                className={
                  reportMode === 'followup' ? 'btn-primary' : 'btn-secondary'
                }
                onClick={() => setReportMode('followup')}
              >
                รายงานติดตามคะแนนไม่ผ่านครึ่ง
              </button>
            </div>

            {reportMode === 'followup' && (
              <div
                className="row-actions"
                style={{ flexWrap: 'wrap', alignItems: 'center' }}
              >
                <button
                  type="button"
                  className={
                    followUpGroupMode === 'student'
                      ? 'btn-primary btn-compact'
                      : 'btn-secondary btn-compact'
                  }
                  onClick={() => setFollowUpGroupMode('student')}
                >
                  เรียงตามนักเรียน
                </button>
                <button
                  type="button"
                  className={
                    followUpGroupMode === 'subject'
                      ? 'btn-primary btn-compact'
                      : 'btn-secondary btn-compact'
                  }
                  onClick={() => setFollowUpGroupMode('subject')}
                >
                  เรียงตามรายวิชา
                </button>
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={includeMissingInFollowUp}
                    onChange={(e) =>
                      setIncludeMissingInFollowUp(e.target.checked)
                    }
                  />
                  <span>รวมช่องที่ยังไม่กรอกคะแนนด้วย</span>
                </label>
              </div>
            )}

            <PeriodFilterBar
              visiblePeriodKeys={visiblePeriodKeys}
              selectedPeriodKeys={selectedPeriodKeys}
              onTogglePeriod={togglePeriod}
            />
          </div>
        )}

        {unsubmittedAssignments.length > 0 && (
          <div
            className="alert alert-warning"
            role="status"
            style={{ marginTop: '0.75rem', marginBottom: 0 }}
          >
            <strong>
              แจ้งเตือนก่อนพิมพ์: มี {unsubmittedAssignments.length} รายวิชาในห้องนี้ที่ยังไม่ได้กดยืนยันส่งคะแนนในช่วงที่เลือก
            </strong>{' '}
            (ระบบแสดงคะแนนล่าสุดที่มีอยู่แล้ว):{' '}
            {unsubmittedAssignments
              .map((a) => `${a.subjectCode} ${a.subjectName}`)
              .join(', ')}
          </div>
        )}
      </section>

      {termsLoading || (loading && !report) ? (
        <LoadingCard message="กำลังโหลดใบแจ้งผลคะแนนทั้งห้อง..." />
      ) : terms.length === 0 ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีภาคเรียนในระบบ</p>
        </section>
      ) : rooms.length === 0 ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีข้อมูลนักเรียนหรือห้องเรียนในภาคเรียนนี้</p>
        </section>
      ) : !report ? (
        <section className="card">
          <p className="subtitle">กรุณาเลือกห้องเรียนเพื่อดูตัวอย่างใบแจ้งผลคะแนน</p>
        </section>
      ) : visiblePeriodKeys.length === 0 ? (
        <section className="card">
          <p className="subtitle">ยังไม่มีช่วงคะแนนที่เปิดให้แสดงผลในภาคเรียนนี้</p>
        </section>
      ) : report.assignments.length === 0 ? (
        <section className="card">
          <p className="subtitle">
            ยังไม่มีรายวิชาที่สอนสำหรับห้อง {report.gradeLevel}/{report.room}{' '}
            ในภาคเรียน {report.term.displayLabel}
          </p>
        </section>
      ) : reportStudentCount === 0 ? (
        <section className="card">
          <p className="subtitle">ไม่พบรายชื่อนักเรียนที่กำลังศึกษาในห้องนี้</p>
        </section>
      ) : activePeriodKeys.length === 0 ? (
        <section className="card">
          <p className="subtitle">กรุณาเลือกอย่างน้อย 1 ช่วงคะแนนเพื่อแสดงผลและสั่งพิมพ์</p>
        </section>
      ) : reportMode === 'followup' && followUpSummary ? (
        <div className="student-report-pages print-area">
          <BelowHalfFollowUpReportPage
            report={report}
            summary={followUpSummary}
            activePeriodKeys={activePeriodKeys}
            groupMode={followUpGroupMode}
            includeMissing={includeMissingInFollowUp}
            schoolProfile={schoolProfile}
            printDateText={printDateText}
            signatureSlots={schoolSignatureSlots}
          />
        </div>
      ) : (
        <div className="student-report-pages print-area">
          {targetStudents.map((student) => (
            <StudentScoreReportPage
              key={student.studentId}
              report={report}
              student={student}
              activePeriodKeys={activePeriodKeys}
              schoolProfile={schoolProfile}
              printDateText={printDateText}
              signatureSlots={signatureSlots}
            />
          ))}
        </div>
      )}
    </div>
  );
}
