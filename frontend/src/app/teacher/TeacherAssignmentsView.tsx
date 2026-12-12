import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type ApiClient,
  type MaxScoresByPeriod,
  type RoomOption,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import {
  runWithPopup,
  showSuccessToast,
  withColdLoadingPopup,
} from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { getErrorMessage } from '../errors.js';
import { useAcademicTerms } from '../useAcademicTerms.js';

interface TeacherAssignmentsViewProps {
  api: ApiClient;
  token: string;
  onOpenScoreGrid?: (assignmentId: string) => void;
  onOpenReport?: (assignmentId: string) => void;
}

const DEFAULT_MAX_SCORES: MaxScoresByPeriod = {
  pre_midterm: 25,
  midterm: 20,
  post_midterm: 25,
  final: 30,
};

export function TeacherAssignmentsView({
  api,
  token,
  onOpenScoreGrid,
  onOpenReport,
}: TeacherAssignmentsViewProps) {
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  } = useAcademicTerms(api, token);
  const [rooms, setRooms] = useState<RoomOption[]>(
    () =>
      (selectedTermId
        ? peekCached<RoomOption[]>(api, cacheKeys.rooms(token, selectedTermId))
        : undefined) ?? [],
  );
  const [assignments, setAssignments] = useState<TeachingAssignmentSummary[]>(
    () =>
      (selectedTermId
        ? peekCached<TeachingAssignmentSummary[]>(
            api,
            cacheKeys.assignments(token, selectedTermId),
          )
        : undefined) ?? [],
  );
  const [selectedDetail, setSelectedDetail] =
    useState<TeachingAssignmentDetail | null>(null);
  const [loading, setLoading] = useState(
    () =>
      !(
        selectedTermId &&
        peekCached<TeachingAssignmentSummary[]>(
          api,
          cacheKeys.assignments(token, selectedTermId),
        )
      ),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [selectedRoomKey, setSelectedRoomKey] = useState(() => {
    const cachedRooms = selectedTermId
      ? peekCached<RoomOption[]>(api, cacheKeys.rooms(token, selectedTermId))
      : undefined;
    const first = cachedRooms?.[0];
    return first ? `${first.gradeLevel}::${first.room}` : '';
  });
  const [subjectCode, setSubjectCode] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [maxScores, setMaxScores] = useState<MaxScoresByPeriod>({
    ...DEFAULT_MAX_SCORES,
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editMaxScores, setEditMaxScores] = useState<MaxScoresByPeriod>({
    ...DEFAULT_MAX_SCORES,
  });

  const selectedTerm = terms.find((t) => t.id === selectedTermId) ?? null;

  useEffect(() => {
    if (termsError) {
      setErrorMessage(termsError);
    }
  }, [termsError]);

  const loadTermData = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!selectedTermId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const cachedRooms = peekCached<RoomOption[]>(
        api,
        cacheKeys.rooms(token, selectedTermId),
      );
      const cachedAssignments = peekCached<TeachingAssignmentSummary[]>(
        api,
        cacheKeys.assignments(token, selectedTermId),
      );
      const hasCached = Boolean(cachedRooms && cachedAssignments);

      if (hasCached && !options?.manual) {
        setRooms(cachedRooms!);
        setAssignments(cachedAssignments!);
        setSelectedRoomKey((prev) => {
          if (
            prev &&
            cachedRooms!.some((r) => `${r.gradeLevel}::${r.room}` === prev)
          ) {
            return prev;
          }
          const first = cachedRooms![0];
          return first ? `${first.gradeLevel}::${first.room}` : '';
        });
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!hasCached);
        setRefreshing(hasCached);
      }

      setErrorMessage(null);
      try {
        const [roomList, assignmentList] = await withColdLoadingPopup(
          !hasCached || Boolean(options?.manual),
          options?.manual ? 'กำลังรีเฟรชรายวิชาที่สอน...' : 'กำลังโหลดรายวิชาที่สอน...',
          () =>
            Promise.all([
              api.listAvailableRooms(token, selectedTermId),
              api.listTeachingAssignments(token, selectedTermId),
            ]),
        );
        setRooms(roomList);
        setAssignments(assignmentList);
        setSelectedRoomKey((prev) => {
          if (
            prev &&
            roomList.some((r) => `${r.gradeLevel}::${r.room}` === prev)
          ) {
            return prev;
          }
          const first = roomList[0];
          return first ? `${first.gradeLevel}::${first.room}` : '';
        });
        if (options?.manual) {
          showSuccessToast('อัปเดตข้อมูลล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(
          getErrorMessage(error, 'โหลดข้อมูลรายวิชาที่สอนไม่สำเร็จ'),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token, selectedTermId],
  );

  const handleManualRefresh = async () => {
    await reloadTerms();
    await loadTermData({ manual: true });
  };

  useEffect(() => {
    if (!termsLoading) {
      void loadTermData();
    }
  }, [termsLoading, loadTermData]);

  const totalMaxScore = GRADING_PERIOD_ORDER.reduce(
    (sum, k) => sum + (Number(maxScores[k]) || 0),
    0,
  );

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTermId || !selectedRoomKey) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const [gradeLevel = '', room = ''] = selectedRoomKey.split('::');

    const created = await runWithPopup({
      loadingTitle: 'กำลังบันทึกรายวิชาที่สอน...',
      successTitle: 'สร้างรายวิชาที่สอนเรียบร้อยแล้ว',
      errorFallback: 'ไม่สามารถสร้างรายวิชาที่สอนได้',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.createTeachingAssignment({
          token,
          termId: selectedTermId,
          gradeLevel,
          room,
          subjectCode,
          subjectName,
          maxScores,
        }),
    });
    if (created) {
      setSubjectCode('');
      setSubjectName('');
      setMaxScores({ ...DEFAULT_MAX_SCORES });
      await loadTermData();
    }
  };

  const handleSaveEdit = async (assignmentId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังบันทึกการแก้ไขรายวิชา...',
      successTitle: 'อัปเดตรายวิชาที่สอนเรียบร้อยแล้ว',
      errorFallback: 'แก้ไขรายวิชาที่สอนไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.updateTeachingAssignment({
          token,
          assignmentId,
          subjectCode: editCode,
          subjectName: editName,
          maxScores: editMaxScores,
        }),
    });
    if (updated) {
      setEditingId(null);
      await loadTermData();
    }
  };

  const handleViewRoster = async (assignmentId: string) => {
    setErrorMessage(null);
    const detail = await runWithPopup({
      loadingTitle: 'กำลังโหลดข้อมูลนักเรียน...',
      errorFallback: 'โหลดข้อมูลนักเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      task: () => api.getTeachingAssignmentDetail(token, assignmentId),
    });
    if (detail) {
      setSelectedDetail(detail);
    }
  };

  if (termsLoading || (loading && assignments.length === 0 && rooms.length === 0)) {
    return <LoadingCard message="กำลังโหลดรายวิชาที่สอน..." />;
  }

  if (terms.length === 0 && !termsLoading && !loading) {
    return (
      <section className="card">
        <h2>รายวิชาที่สอน</h2>
        {errorMessage ? (
          <div className="alert alert-error" role="alert">
            {errorMessage}
          </div>
        ) : (
          <p className="subtitle">ยังไม่มีภาคเรียนในระบบ กรุณาติดต่อแอดมิน</p>
        )}
      </section>
    );
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2>รายวิชาที่สอน</h2>
            <RefreshingPill visible={refreshing} />
          </div>
          <div className="row-actions" style={{ alignItems: 'flex-end' }}>
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => {
                  setSelectedTermId(e.target.value);
                  setSelectedRoomKey('');
                  setSelectedDetail(null);
                }}
              >
                {terms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.displayLabel} {term.isActive ? '(ปัจจุบัน)' : '(อ่านอย่างเดียว)'}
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

        {selectedTerm?.isActive && (
          <form onSubmit={handleCreate} className="stack">
            <div className="grid-form">
              <label className="field">
                <span>ชั้น / ห้องเรียน</span>
                <select
                  value={selectedRoomKey}
                  onChange={(e) => setSelectedRoomKey(e.target.value)}
                  required
                >
                  <option value="">-- เลือกชั้น/ห้อง --</option>
                  {rooms.map((r) => (
                    <option
                      key={`${r.gradeLevel}::${r.room}`}
                      value={`${r.gradeLevel}::${r.room}`}
                    >
                      {r.gradeLevel}/{r.room} ({r.activeStudentCount} คน)
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>รหัสวิชา</span>
                <input
                  type="text"
                  value={subjectCode}
                  onChange={(e) => setSubjectCode(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>ชื่อวิชา</span>
                <input
                  type="text"
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  required
                />
              </label>
            </div>

            <div className="grid-form">
              {GRADING_PERIOD_ORDER.map((periodKey) => (
                <label key={periodKey} className="field">
                  <span>คะแนนเต็ม {GRADING_PERIOD_LABELS[periodKey]}</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={maxScores[periodKey]}
                    onChange={(e) =>
                      setMaxScores((prev) => ({
                        ...prev,
                        [periodKey]: Number(e.target.value),
                      }))
                    }
                    required
                  />
                </label>
              ))}
              <div className="form-action-end">
                <button type="submit" className="btn-primary">
                  บันทึกรายวิชาที่สอน
                </button>
              </div>
            </div>
            <p className="subtitle">
              ผลรวมคะแนนเต็ม 4 ช่วง: <strong>{totalMaxScore}</strong> / 100
            </p>
          </form>
        )}
      </section>

      <section className="card">
        <h3>รายการวิชาที่สอน ({assignments.length})</h3>
        {loading ? (
          <p>กำลังโหลด...</p>
        ) : assignments.length === 0 ? (
          <p className="subtitle">ยังไม่มีรายวิชาที่สอนในภาคเรียนนี้</p>
        ) : (
          <div className="stack">
            {assignments.map((item) => (
              <div key={item.id} className="subcard">
                {editingId === item.id ? (
                  <div className="stack">
                    <div className="grid-form">
                      <label className="field">
                        <span>แก้ไขรหัสวิชา</span>
                        <input
                          type="text"
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                        />
                      </label>
                      <label className="field">
                        <span>แก้ไขชื่อวิชา</span>
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="grid-form">
                      {GRADING_PERIOD_ORDER.map((periodKey) => {
                        const isLocked =
                          item.visiblePeriods.find(
                            (p) => p.periodKey === periodKey,
                          )?.status === 'locked';
                        return (
                          <label key={periodKey} className="field">
                            <span>
                              แก้ไขเต็ม {GRADING_PERIOD_LABELS[periodKey]}
                              {isLocked ? ' (ปิดรับแล้ว)' : ''}
                            </span>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              disabled={isLocked}
                              value={editMaxScores[periodKey]}
                              onChange={(e) =>
                                setEditMaxScores((prev) => ({
                                  ...prev,
                                  [periodKey]: Number(e.target.value),
                                }))
                              }
                            />
                          </label>
                        );
                      })}
                    </div>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => void handleSaveEdit(item.id)}
                      >
                        บันทึกการแก้ไข
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setEditingId(null)}
                      >
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="row-between">
                    <div>
                      <strong>
                        {item.subjectCode} {item.subjectName}
                      </strong>{' '}
                      — {item.gradeLevel}/{item.room} ({item.activeStudentCount} คน)
                      <div className="subtitle" style={{ marginTop: '0.25rem' }}>
                        สัดส่วน: ก่อนกลางภาค {item.maxScores.pre_midterm} / กลางภาค{' '}
                        {item.maxScores.midterm} / หลังกลางภาค{' '}
                        {item.maxScores.post_midterm} / ปลายภาค {item.maxScores.final}
                      </div>
                    </div>
                    <div className="row-actions">
                      {onOpenScoreGrid && (
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => onOpenScoreGrid(item.id)}
                        >
                          กรอกคะแนน
                        </button>
                      )}
                      {onOpenReport && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => onOpenReport(item.id)}
                        >
                          พิมพ์รายงาน
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => void handleViewRoster(item.id)}
                      >
                        ดูข้อมูลนักเรียน
                      </button>
                      {selectedTerm?.isActive && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditCode(item.subjectCode);
                            setEditName(item.subjectName);
                            setEditMaxScores({ ...item.maxScores });
                          }}
                        >
                          ตั้งค่าวิชา
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {selectedDetail && (
        <section className="card">
          <h3>
            ข้อมูลนักเรียนที่ซิงก์กับทะเบียนกลาง: {selectedDetail.assignment.subjectCode}{' '}
            ({selectedDetail.assignment.gradeLevel}/{selectedDetail.assignment.room})
          </h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>เลขที่</th>
                <th>รหัสนักเรียน</th>
                <th>ชื่อ-นามสกุล</th>
              </tr>
            </thead>
            <tbody>
              {selectedDetail.students.map((st) => (
                <tr key={st.studentId}>
                  <td>{st.seatNumber}</td>
                  <td>{st.studentCode}</td>
                  <td>{st.fullName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
