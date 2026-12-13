import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_DIRECTOR_TITLE,
  GRADING_PERIOD_LABELS,
  type ApiClient,
  type GradingPeriodKey,
  type RoomOption,
  type RoomScoreReportAssignment,
  type RoomScoreReportData,
  type SchoolProfile,
  type SignatureDirectory,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import { showSuccessToast, withColdLoadingPopup } from '../../utils/popup.js';
import { sumVisibleScores } from '../../utils/scoreSummary.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { getErrorMessage } from '../errors.js';
import { SchoolBrandBlock } from '../SchoolBrandHeader.js';
import { useAcademicTerms } from '../useAcademicTerms.js';

interface StudentScoreReportPanelProps {
  api: ApiClient;
  token: string;
  schoolProfile: SchoolProfile;
}

const ADVISOR_STORAGE_PREFIX = 'score_system_room_advisors';
const BLANK_SIGNATURE_LINE = '......................................................';

interface StoredAdvisors {
  advisor1TeacherId: string;
  advisor1: string;
  advisor2TeacherId: string;
  advisor2: string;
}

function getAdvisorStorageKey(termId: string, roomKey: string): string {
  return `${ADVISOR_STORAGE_PREFIX}::${termId}::${roomKey}`;
}

function loadStoredAdvisors(termId: string, roomKey: string): StoredAdvisors {
  if (!termId || !roomKey) {
    return {
      advisor1TeacherId: '',
      advisor1: '',
      advisor2TeacherId: '',
      advisor2: '',
    };
  }
  try {
    const raw = window.localStorage.getItem(getAdvisorStorageKey(termId, roomKey));
    if (!raw) {
      return {
        advisor1TeacherId: '',
        advisor1: '',
        advisor2TeacherId: '',
        advisor2: '',
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAdvisors>;
    return {
      advisor1TeacherId:
        typeof parsed.advisor1TeacherId === 'string'
          ? parsed.advisor1TeacherId
          : '',
      advisor1: typeof parsed.advisor1 === 'string' ? parsed.advisor1 : '',
      advisor2TeacherId:
        typeof parsed.advisor2TeacherId === 'string'
          ? parsed.advisor2TeacherId
          : '',
      advisor2: typeof parsed.advisor2 === 'string' ? parsed.advisor2 : '',
    };
  } catch {
    return {
      advisor1TeacherId: '',
      advisor1: '',
      advisor2TeacherId: '',
      advisor2: '',
    };
  }
}

function saveStoredAdvisors(
  termId: string,
  roomKey: string,
  advisors: StoredAdvisors,
): void {
  if (!termId || !roomKey) {
    return;
  }
  try {
    window.localStorage.setItem(
      getAdvisorStorageKey(termId, roomKey),
      JSON.stringify(advisors),
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function parseRoomKey(roomKey: string): { gradeLevel: string; room: string } | null {
  if (!roomKey) {
    return null;
  }
  const sepIndex = roomKey.indexOf('::');
  if (sepIndex < 0) {
    return null;
  }
  const gradeLevel = roomKey.slice(0, sepIndex);
  const room = roomKey.slice(sepIndex + 2);
  if (!gradeLevel || !room) {
    return null;
  }
  return { gradeLevel, room };
}

interface FormattedScoreCell {
  text: string;
  isBelowHalf: boolean;
}

function formatPeriodScoreCell(
  value: number | null | undefined,
  maxScore: number,
): FormattedScoreCell {
  if (maxScore <= 0) {
    return { text: '-', isBelowHalf: false };
  }
  if (value === null || value === undefined) {
    return { text: `- / ${maxScore}`, isBelowHalf: false };
  }
  return {
    text: `${value} / ${maxScore}`,
    isBelowHalf: value < maxScore / 2,
  };
}

function formatTotalScoreCell(
  assignment: RoomScoreReportAssignment,
  studentId: string,
  activePeriodKeys: readonly GradingPeriodKey[],
): FormattedScoreCell {
  const maxSum = activePeriodKeys.reduce(
    (sum, pk) => sum + (assignment.maxScores[pk] ?? 0),
    0,
  );
  if (maxSum <= 0) {
    return { text: '-', isBelowHalf: false };
  }
  const studentScores = assignment.scoresByStudentId[studentId] ?? {};
  const { total } = sumVisibleScores(studentScores, activePeriodKeys);
  if (total === null) {
    return { text: `- / ${maxSum}`, isBelowHalf: false };
  }
  const enteredMaxSum = activePeriodKeys.reduce((sum, pk) => {
    const val = studentScores[pk];
    return val !== null && val !== undefined
      ? sum + (assignment.maxScores[pk] ?? 0)
      : sum;
  }, 0);
  return {
    text: `${total} / ${maxSum}`,
    isBelowHalf: enteredMaxSum > 0 && total < enteredMaxSum / 2,
  };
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

  const initialCachedRooms = selectedTermId
    ? peekCached<RoomOption[]>(api, cacheKeys.rooms(token, selectedTermId))
    : undefined;
  const initialRoomKey = initialCachedRooms?.[0]
    ? `${initialCachedRooms[0].gradeLevel}::${initialCachedRooms[0].room}`
    : '';
  const initialParsedRoom = parseRoomKey(initialRoomKey);
  const initialCachedReport =
    selectedTermId && initialParsedRoom
      ? peekCached<RoomScoreReportData>(
          api,
          cacheKeys.roomScoreReport(
            token,
            selectedTermId,
            initialParsedRoom.gradeLevel,
            initialParsedRoom.room,
          ),
        )
      : undefined;

  const initialCachedSignatures = peekCached<SignatureDirectory>(
    api,
    cacheKeys.signatures(token),
  );
  const [rooms, setRooms] = useState<RoomOption[]>(
    () => initialCachedRooms ?? [],
  );
  const [selectedRoomKey, setSelectedRoomKey] = useState(initialRoomKey);
  const [report, setReport] = useState<RoomScoreReportData | null>(
    () => initialCachedReport ?? null,
  );
  const [signatureDir, setSignatureDir] = useState<SignatureDirectory | null>(
    () => initialCachedSignatures ?? null,
  );
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedPeriodKeys, setSelectedPeriodKeys] = useState<
    GradingPeriodKey[]
  >(() => initialCachedReport?.visiblePeriodKeys ?? []);
  const [showElectronicSignatures, setShowElectronicSignatures] =
    useState(true);
  const [advisor1TeacherId, setAdvisor1TeacherId] = useState(
    () => loadStoredAdvisors(selectedTermId, initialRoomKey).advisor1TeacherId,
  );
  const [advisor1, setAdvisor1] = useState(
    () => loadStoredAdvisors(selectedTermId, initialRoomKey).advisor1,
  );
  const [advisor2TeacherId, setAdvisor2TeacherId] = useState(
    () => loadStoredAdvisors(selectedTermId, initialRoomKey).advisor2TeacherId,
  );
  const [advisor2, setAdvisor2] = useState(
    () => loadStoredAdvisors(selectedTermId, initialRoomKey).advisor2,
  );
  const [loading, setLoading] = useState(!initialCachedReport);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSignatures = useCallback(async () => {
    try {
      const dir = await api.getSignatureDirectory(token);
      setSignatureDir(dir);
    } catch {
      // Keep report printable even if signature directory is temporarily unavailable
    }
  }, [api, token]);

  useEffect(() => {
    void loadSignatures();
  }, [loadSignatures]);

  useEffect(() => {
    if (termsError) {
      setErrorMessage(termsError);
    }
  }, [termsError]);

  useEffect(() => {
    const stored = loadStoredAdvisors(selectedTermId, selectedRoomKey);
    setAdvisor1TeacherId(stored.advisor1TeacherId);
    setAdvisor1(stored.advisor1);
    setAdvisor2TeacherId(stored.advisor2TeacherId);
    setAdvisor2(stored.advisor2);
  }, [selectedTermId, selectedRoomKey]);

  const persistAdvisors = (patch: Partial<StoredAdvisors>) => {
    const next: StoredAdvisors = {
      advisor1TeacherId,
      advisor1,
      advisor2TeacherId,
      advisor2,
      ...patch,
    };
    setAdvisor1TeacherId(next.advisor1TeacherId);
    setAdvisor1(next.advisor1);
    setAdvisor2TeacherId(next.advisor2TeacherId);
    setAdvisor2(next.advisor2);
    saveStoredAdvisors(selectedTermId, selectedRoomKey, next);
  };

  useEffect(() => {
    if (termsLoading) {
      return;
    }
    if (!selectedTermId) {
      setRooms([]);
      setSelectedRoomKey('');
      setReport(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const cachedRooms = peekCached<RoomOption[]>(
      api,
      cacheKeys.rooms(token, selectedTermId),
    );
    if (cachedRooms) {
      setRooms(cachedRooms);
      if (cachedRooms.length === 0) {
        setSelectedRoomKey('');
        setReport(null);
        setLoading(false);
      } else {
        setSelectedRoomKey((prev) =>
          prev && cachedRooms.some((r) => `${r.gradeLevel}::${r.room}` === prev)
            ? prev
            : `${cachedRooms[0]!.gradeLevel}::${cachedRooms[0]!.room}`,
        );
      }
    } else {
      setLoading(true);
    }

    withColdLoadingPopup(
      !cachedRooms,
      'กำลังโหลดรายการห้องเรียน...',
      () => api.listAvailableRooms(token, selectedTermId),
    )
      .then((list) => {
        if (cancelled) {
          return;
        }
        setRooms(list);
        if (list.length === 0) {
          setSelectedRoomKey('');
          setReport(null);
          setLoading(false);
          return;
        }
        setSelectedRoomKey((prev) =>
          prev && list.some((r) => `${r.gradeLevel}::${r.room}` === prev)
            ? prev
            : `${list[0]!.gradeLevel}::${list[0]!.room}`,
        );
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(getErrorMessage(error, 'โหลดรายการห้องเรียนไม่สำเร็จ'));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, token, selectedTermId, termsLoading]);

  const loadReport = useCallback(
    async (options?: { manual?: boolean }) => {
      const parsed = parseRoomKey(selectedRoomKey);
      if (!selectedTermId || !parsed) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const cached = peekCached<RoomScoreReportData>(
        api,
        cacheKeys.roomScoreReport(
          token,
          selectedTermId,
          parsed.gradeLevel,
          parsed.room,
        ),
      );

      if (cached && !options?.manual) {
        setReport(cached);
        setSelectedPeriodKeys((prev) => {
          const valid = prev.filter((k) => cached.visiblePeriodKeys.includes(k));
          return valid.length > 0 ? valid : cached.visiblePeriodKeys;
        });
        setSelectedStudentId((prev) =>
          prev && cached.students.some((s) => s.studentId === prev) ? prev : '',
        );
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!cached);
        setRefreshing(Boolean(cached));
      }

      setErrorMessage(null);
      try {
        const nextReport = await withColdLoadingPopup(
          !cached || Boolean(options?.manual),
          options?.manual
            ? 'กำลังรีเฟรชใบแจ้งผลคะแนน...'
            : 'กำลังโหลดใบแจ้งผลคะแนนทั้งห้อง...',
          () =>
            api.getRoomScoreReport({
              token,
              termId: selectedTermId,
              gradeLevel: parsed.gradeLevel,
              room: parsed.room,
            }),
        );
        setReport(nextReport);
        setSelectedPeriodKeys((prev) => {
          if (options?.manual) {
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
        if (options?.manual) {
          showSuccessToast('อัปเดตใบแจ้งผลคะแนนล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error, 'โหลดใบแจ้งผลคะแนนไม่สำเร็จ'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token, selectedTermId, selectedRoomKey],
  );

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleManualRefresh = async () => {
    await Promise.all([reloadTerms(), loadSignatures()]);
    await loadReport({ manual: true });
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

  const canPrint = Boolean(
    report &&
      visiblePeriodKeys.length > 0 &&
      activePeriodKeys.length > 0 &&
      report.assignments.length > 0 &&
      targetStudents.length > 0,
  );

  const activeTeacherOptions = useMemo(
    () =>
      (signatureDir?.teachers ?? []).filter((t) => t.status === 'active'),
    [signatureDir],
  );
  const selectedAdvisor1Teacher = activeTeacherOptions.find(
    (t) => t.teacherId === advisor1TeacherId,
  );
  const selectedAdvisor2Teacher = activeTeacherOptions.find(
    (t) => t.teacherId === advisor2TeacherId,
  );

  const printDateText = new Date().toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const directorDisplayName =
    schoolProfile.directorName.trim() || BLANK_SIGNATURE_LINE;
  const directorDisplayTitle =
    schoolProfile.directorTitle.trim() || DEFAULT_DIRECTOR_TITLE;
  const advisor1Display =
    selectedAdvisor1Teacher?.fullName.trim() ||
    advisor1.trim() ||
    BLANK_SIGNATURE_LINE;
  const advisor2Display =
    selectedAdvisor2Teacher?.fullName.trim() ||
    advisor2.trim() ||
    BLANK_SIGNATURE_LINE;
  const advisor1Signature = showElectronicSignatures
    ? (selectedAdvisor1Teacher?.signatureDataUrl ?? null)
    : null;
  const advisor2Signature = showElectronicSignatures
    ? (selectedAdvisor2Teacher?.signatureDataUrl ?? null)
    : null;
  const directorSignature = showElectronicSignatures
    ? (signatureDir?.directorSignatureDataUrl ?? null)
    : null;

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

        <div className="grid-form" style={{ marginTop: '0.75rem' }}>
          <label className="field">
            <span>ภาคเรียน</span>
            <select
              value={selectedTermId}
              onChange={(e) => {
                setSelectedTermId(e.target.value);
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
                rooms.map((r) => {
                  const key = `${r.gradeLevel}::${r.room}`;
                  return (
                    <option key={key} value={key}>
                      {r.gradeLevel}/{r.room} ({r.activeStudentCount} คน)
                    </option>
                  );
                })
              )}
            </select>
          </label>

          <label className="field">
            <span>นักเรียนที่ต้องการพิมพ์</span>
            <select
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              disabled={!report || report.students.length === 0}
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

        <div className="grid-form" style={{ marginTop: '0.75rem' }}>
          <div className="stack" style={{ gap: '0.4rem' }}>
            <label className="field">
              <span>เลือกครูที่ปรึกษา (คนที่ 1)</span>
              <select
                value={advisor1TeacherId}
                onChange={(e) =>
                  persistAdvisors({ advisor1TeacherId: e.target.value })
                }
              >
                <option value="">-- พิมพ์ชื่อเอง / เว้นว่าง --</option>
                {activeTeacherOptions.map((t) => (
                  <option key={t.teacherId} value={t.teacherId}>
                    {t.fullName}
                    {t.signatureDataUrl ? ' (มีลายเซ็น)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {advisor1TeacherId ? (
              !selectedAdvisor1Teacher?.signatureDataUrl && (
                <p className="subtitle" style={{ margin: 0, fontSize: '0.84rem' }}>
                  ครูท่านนี้ยังไม่ได้ตั้งค่าลายเซ็นอิเล็กทรอนิกส์ (ระบบจะเว้นว่างไว้เซ็นมือ)
                </p>
              )
            ) : (
              <label className="field">
                <span>ชื่อครูที่ปรึกษา (คนที่ 1)</span>
                <input
                  type="text"
                  placeholder="เว้นว่างได้หากต้องการเขียนมือ"
                  value={advisor1}
                  onChange={(e) => persistAdvisors({ advisor1: e.target.value })}
                />
              </label>
            )}
          </div>

          <div className="stack" style={{ gap: '0.4rem' }}>
            <label className="field">
              <span>เลือกครูที่ปรึกษา (คนที่ 2)</span>
              <select
                value={advisor2TeacherId}
                onChange={(e) =>
                  persistAdvisors({ advisor2TeacherId: e.target.value })
                }
              >
                <option value="">-- พิมพ์ชื่อเอง / เว้นว่าง --</option>
                {activeTeacherOptions.map((t) => (
                  <option key={t.teacherId} value={t.teacherId}>
                    {t.fullName}
                    {t.signatureDataUrl ? ' (มีลายเซ็น)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {advisor2TeacherId ? (
              !selectedAdvisor2Teacher?.signatureDataUrl && (
                <p className="subtitle" style={{ margin: 0, fontSize: '0.84rem' }}>
                  ครูท่านนี้ยังไม่ได้ตั้งค่าลายเซ็นอิเล็กทรอนิกส์ (ระบบจะเว้นว่างไว้เซ็นมือ)
                </p>
              )
            ) : (
              <label className="field">
                <span>ชื่อครูที่ปรึกษา (คนที่ 2)</span>
                <input
                  type="text"
                  placeholder="เว้นว่างได้หากต้องการเขียนมือ"
                  value={advisor2}
                  onChange={(e) => persistAdvisors({ advisor2: e.target.value })}
                />
              </label>
            )}
          </div>
        </div>

        <div
          className="row-actions"
          style={{ flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}
        >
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

        {report && visiblePeriodKeys.length > 0 && (
          <div
            className="row-actions"
            style={{ flexWrap: 'wrap', marginTop: '0.75rem' }}
          >
            <span>เลือกช่วงคะแนนที่แสดง:</span>
            {visiblePeriodKeys.map((pk) => (
              <label key={pk} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={selectedPeriodKeys.includes(pk)}
                  onChange={() => togglePeriod(pk)}
                />
                <span>{GRADING_PERIOD_LABELS[pk]}</span>
              </label>
            ))}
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
      ) : targetStudents.length === 0 ? (
        <section className="card">
          <p className="subtitle">ไม่พบรายชื่อนักเรียนที่กำลังศึกษาในห้องนี้</p>
        </section>
      ) : activePeriodKeys.length === 0 ? (
        <section className="card">
          <p className="subtitle">กรุณาเลือกอย่างน้อย 1 ช่วงคะแนนเพื่อแสดงผลและสั่งพิมพ์</p>
        </section>
      ) : (
        <div className="student-report-pages print-area">
          {targetStudents.map((student) => (
            <article
              key={student.studentId}
              className="paper-canvas student-report-page"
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
                    <strong>ระดับชั้น/ห้อง:</strong> {report.gradeLevel}/
                    {report.room} | <strong>วันที่พิมพ์:</strong> {printDateText}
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
                  {report.assignments.map((assignment) => {
                    const studentScores =
                      assignment.scoresByStudentId[student.studentId] ?? {};
                    const totalCell = formatTotalScoreCell(
                      assignment,
                      student.studentId,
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

              <section
                className="student-report-signatures"
                aria-label="ส่วนลงนาม"
              >
                <div className="signature-box">
                  <div className="signature-line-wrap">
                    {advisor1Signature && (
                      <img
                        src={advisor1Signature}
                        alt={`ลายเซ็น ${advisor1Display}`}
                        className="signature-stamp-img"
                      />
                    )}
                    <div className="signature-line">
                      ลงชื่อ {BLANK_SIGNATURE_LINE}
                    </div>
                  </div>
                  <div className="signature-name">({advisor1Display})</div>
                  <div className="signature-role">ครูที่ปรึกษา</div>
                </div>

                <div className="signature-box">
                  <div className="signature-line-wrap">
                    {advisor2Signature && (
                      <img
                        src={advisor2Signature}
                        alt={`ลายเซ็น ${advisor2Display}`}
                        className="signature-stamp-img"
                      />
                    )}
                    <div className="signature-line">
                      ลงชื่อ {BLANK_SIGNATURE_LINE}
                    </div>
                  </div>
                  <div className="signature-name">({advisor2Display})</div>
                  <div className="signature-role">ครูที่ปรึกษา</div>
                </div>

                <div className="signature-box">
                  <div className="signature-line-wrap">
                    {directorSignature && (
                      <img
                        src={directorSignature}
                        alt={`ลายเซ็น ${directorDisplayName}`}
                        className="signature-stamp-img"
                      />
                    )}
                    <div className="signature-line">
                      ลงชื่อ {BLANK_SIGNATURE_LINE}
                    </div>
                  </div>
                  <div className="signature-name">({directorDisplayName})</div>
                  <div className="signature-role">{directorDisplayTitle}</div>
                </div>

                <div className="signature-box">
                  <div className="signature-line-wrap">
                    <div className="signature-line">
                      ลงชื่อ {BLANK_SIGNATURE_LINE}
                    </div>
                  </div>
                  <div className="signature-name">({BLANK_SIGNATURE_LINE})</div>
                  <div className="signature-role">ผู้ปกครองนักเรียน</div>
                  <div className="signature-date">
                    วันที่รับทราบ ........ / ........ / ........
                  </div>
                </div>
              </section>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
