import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  GRADING_PERIOD_LABELS,
  GRADING_PERIOD_ORDER,
  type ApiClient,
  type MaxScoresByPeriod,
  type TeachingAssignmentDetail,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import { confirmDialog, runWithPopup } from '../../utils/popup.js';
import {
  DEFAULT_MAX_SCORES,
  groupAndSortAssignments,
  isPeriodLockedOnAssignment,
  projectRoomPicker,
  pruneValidRoomKeys,
  resolveSelectedRoomTargets,
  sumMaxScores,
  toggleGradeRoomSelection,
  toggleRoomSelection,
  type SubjectAssignmentGroup,
} from '../../utils/teachingAssignmentPlan.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery } from '../useCachedQuery.js';

interface TeacherAssignmentsViewProps {
  api: ApiClient;
  token: string;
  onOpenScoreGrid?: (assignmentId: string) => void;
  onOpenReport?: (assignmentId: string) => void;
}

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
  const termArgs: [string, string] | null =
    !termsLoading && selectedTermId ? [token, selectedTermId] : null;
  const formRef = useRef<HTMLFormElement | null>(null);

  const [selectedRoomKeys, setSelectedRoomKeys] = useState<string[]>([]);

  const roomsQuery = useCachedQuery(api, 'listAvailableRooms', termArgs, {
    silent: true,
    errorFallback: 'โหลดข้อมูลรายวิชาที่สอนไม่สำเร็จ',
    onData: (roomList) => {
      setSelectedRoomKeys((prev) => pruneValidRoomKeys(prev, roomList));
    },
  });
  const assignmentsQuery = useCachedQuery(
    api,
    'listTeachingAssignments',
    termArgs,
    {
      loadingTitle: 'กำลังโหลดรายวิชาที่สอน...',
      refreshTitle: 'กำลังรีเฟรชรายวิชาที่สอน...',
      refreshSuccessToast: 'อัปเดตข้อมูลล่าสุดแล้ว',
      errorFallback: 'โหลดข้อมูลรายวิชาที่สอนไม่สำเร็จ',
    },
  );

  const rooms = roomsQuery.data ?? [];
  const assignments = assignmentsQuery.data ?? [];
  const [selectedDetail, setSelectedDetail] =
    useState<TeachingAssignmentDetail | null>(null);
  const loading = assignmentsQuery.loading || roomsQuery.loading;
  const refreshing = assignmentsQuery.refreshing || roomsQuery.refreshing;
  const [actionError, setErrorMessage] = useState<string | null>(null);
  const errorMessage =
    actionError ?? assignmentsQuery.error ?? roomsQuery.error ?? termsError;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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

  const roomPicker = useMemo(
    () =>
      projectRoomPicker({
        rooms,
        assignments,
        draftSubjectCode: subjectCode,
        selectedRoomKeys,
      }),
    [rooms, assignments, subjectCode, selectedRoomKeys],
  );

  const groupedAssignments = useMemo(
    () => groupAndSortAssignments(assignments),
    [assignments],
  );

  const createMaxSum = sumMaxScores(maxScores);
  const editMaxSum = sumMaxScores(editMaxScores);

  const loadTermData = async (options?: { manual?: boolean }) => {
    setErrorMessage(null);
    await Promise.all([roomsQuery.reload(), assignmentsQuery.reload(options)]);
  };

  const handleManualRefresh = async () => {
    await reloadTerms();
    await loadTermData({ manual: true });
  };

  const handlePrefillAddRooms = (group: SubjectAssignmentGroup) => {
    const template = group.items[0];
    setErrorMessage(null);
    setStatusMessage(null);
    setSubjectCode(group.subjectCode);
    setSubjectName(group.subjectName);
    if (template) {
      setMaxScores({ ...template.maxScores });
    }
    setSelectedRoomKeys([]);
    formRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTermId || roomPicker.effectiveSelectedRoomKeys.length === 0) {
      return;
    }
    const targetRooms = resolveSelectedRoomTargets(
      roomPicker.effectiveSelectedRoomKeys,
    );
    if (targetRooms.length === 0) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    const created = await runWithPopup({
      loadingTitle:
        targetRooms.length === 1
          ? 'กำลังบันทึกรายวิชาที่สอน...'
          : `กำลังบันทึกรายวิชาที่สอน (${targetRooms.length} ห้อง)...`,
      successTitle:
        targetRooms.length === 1
          ? 'สร้างรายวิชาที่สอนเรียบร้อยแล้ว'
          : `สร้างรายวิชาที่สอน ${targetRooms.length} ห้องเรียบร้อยแล้ว`,
      errorFallback: 'ไม่สามารถสร้างรายวิชาที่สอนได้',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.createTeachingAssignments({
          token,
          termId: selectedTermId,
          rooms: targetRooms,
          subjectCode,
          subjectName,
          maxScores,
        }),
    });
    if (created) {
      setSubjectCode('');
      setSubjectName('');
      setMaxScores({ ...DEFAULT_MAX_SCORES });
      setSelectedRoomKeys([]);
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

  const handleDelete = async (item: TeachingAssignmentSummary) => {
    const confirmed = await confirmDialog(
      `ลบรายวิชา ${item.subjectCode} (${item.gradeLevel}/${item.room})?`,
      'สามารถลบได้เฉพาะรายวิชาที่ยังไม่มีคะแนนบันทึกอยู่และยังไม่ได้ยืนยันส่งคะแนน',
      'ยืนยันลบรายวิชา',
    );
    if (!confirmed) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const ok = await runWithPopup({
      loadingTitle: 'กำลังลบรายวิชาที่สอน...',
      successTitle: 'ลบรายวิชาที่สอนเรียบร้อยแล้ว',
      errorFallback: 'ลบรายวิชาที่สอนไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: async () => {
        await api.deleteTeachingAssignment({
          token,
          assignmentId: item.id,
        });
        return true;
      },
    });
    if (ok) {
      if (selectedDetail?.assignment.id === item.id) {
        setSelectedDetail(null);
      }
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
                  setSelectedRoomKeys([]);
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
          <form ref={formRef} onSubmit={handleCreate} className="stack">
            <div className="grid-form">
              <label className="field">
                <span>รหัสวิชา</span>
                <input
                  type="text"
                  placeholder="เช่น ว21101"
                  value={subjectCode}
                  onChange={(e) => setSubjectCode(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>ชื่อวิชา</span>
                <input
                  type="text"
                  placeholder="เช่น วิทยาศาสตร์ 1"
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
            </div>

            <p className="subtitle" style={{ margin: 0 }}>
              ผลรวมคะแนนเต็ม 4 ช่วง: <strong>{createMaxSum.total}</strong> / 100
            </p>

            <div className="room-picker-box">
              <div className="row-between">
                <div>
                  <strong>เลือกห้องเรียนที่สอน</strong>{' '}
                  <span className="subtitle">
                    (เลือกได้หลายห้องพร้อมกัน — เลือกแล้ว{' '}
                    {roomPicker.effectiveSelectedRoomKeys.length} ห้อง)
                  </span>
                </div>
                {roomPicker.effectiveSelectedRoomKeys.length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    onClick={() => setSelectedRoomKeys([])}
                  >
                    ล้างการเลือก
                  </button>
                )}
              </div>

              {roomPicker.groups.length === 0 ? (
                <p className="subtitle" style={{ margin: 0 }}>
                  ยังไม่มีห้องเรียนในทะเบียนนักเรียนกลางของภาคเรียนนี้
                </p>
              ) : (
                <div className="stack" style={{ gap: '0.65rem' }}>
                  {roomPicker.groups.map((gradeGroup) => (
                    <div key={gradeGroup.gradeLevel} className="room-grade-row">
                      <div className="room-grade-header">
                        <span className="room-grade-label">
                          ระดับชั้น {gradeGroup.gradeLevel}
                        </span>
                        <button
                          type="button"
                          className="btn-secondary btn-compact"
                          disabled={gradeGroup.selectableKeys.length === 0}
                          onClick={() =>
                            setSelectedRoomKeys((prev) =>
                              toggleGradeRoomSelection(
                                prev,
                                gradeGroup.selectableKeys,
                              ),
                            )
                          }
                        >
                          {gradeGroup.allSelected
                            ? `ยกเลิกทั้งชั้น ${gradeGroup.gradeLevel}`
                            : `เลือกทั้งชั้น ${gradeGroup.gradeLevel}`}
                        </button>
                      </div>
                      <div className="room-chip-grid">
                        {gradeGroup.chips.map((chip) => (
                          <label
                            key={chip.key}
                            className={
                              chip.isDuplicate
                                ? 'room-chip room-chip-disabled'
                                : chip.isChecked
                                  ? 'room-chip room-chip-selected'
                                  : 'room-chip'
                            }
                          >
                            <input
                              type="checkbox"
                              checked={chip.isChecked}
                              disabled={chip.isDuplicate}
                              onChange={() =>
                                setSelectedRoomKeys((prev) =>
                                  toggleRoomSelection(
                                    prev,
                                    chip.key,
                                    roomPicker.duplicateRoomKeys,
                                  ),
                                )
                              }
                            />
                            <span>
                              {chip.room.gradeLevel}/{chip.room.room} (
                              {chip.room.activeStudentCount} คน)
                            </span>
                            {chip.isDuplicate && (
                              <span className="badge badge-muted">
                                มีรายวิชานี้แล้ว
                              </span>
                            )}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="row-between">
              <span className="subtitle">
                {roomPicker.effectiveSelectedRoomKeys.length === 0
                  ? 'กรุณาเลือกอย่างน้อย 1 ห้องเรียนเพื่อบันทึก'
                  : `พร้อมสร้างรายวิชาที่สอน ${roomPicker.effectiveSelectedRoomKeys.length} ห้อง`}
              </span>
              <button
                type="submit"
                className="btn-primary"
                disabled={roomPicker.effectiveSelectedRoomKeys.length === 0}
              >
                {roomPicker.effectiveSelectedRoomKeys.length > 0
                  ? `บันทึกรายวิชาที่สอน (${roomPicker.effectiveSelectedRoomKeys.length} ห้อง)`
                  : 'บันทึกรายวิชาที่สอน'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="card">
        <h3>รายการวิชาที่สอน ({assignments.length})</h3>
        {loading ? (
          <p>กำลังโหลด...</p>
        ) : groupedAssignments.length === 0 ? (
          <p className="subtitle">ยังไม่มีรายวิชาที่สอนในภาคเรียนนี้</p>
        ) : (
          <div className="stack">
            {groupedAssignments.map((group) => (
              <div key={group.groupKey} className="subject-group-card">
                <div className="subject-group-header">
                  <div className="row-actions" style={{ alignItems: 'center' }}>
                    <strong>
                      {group.subjectCode} {group.subjectName}
                    </strong>
                    <span className="badge badge-muted">
                      {group.items.length} ห้อง
                    </span>
                  </div>
                  {selectedTerm?.isActive && (
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => handlePrefillAddRooms(group)}
                    >
                      + เพิ่มห้องในรายวิชานี้
                    </button>
                  )}
                </div>

                <div className="stack" style={{ gap: '0.6rem' }}>
                  {group.items.map((item) => (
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
                              const isLocked = isPeriodLockedOnAssignment(
                                item,
                                periodKey,
                              );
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
                          <p className="subtitle" style={{ margin: 0 }}>
                            ผลรวมคะแนนเต็ม 4 ช่วง:{' '}
                            <strong>{editMaxSum.total}</strong> / 100
                            {!editMaxSum.isValid && ' (ต้องรวมเท่ากับ 100)'}
                          </p>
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
                              ห้อง {item.gradeLevel}/{item.room}
                            </strong>{' '}
                            ({item.activeStudentCount} คน)
                            <div
                              className="subtitle"
                              style={{ marginTop: '0.25rem' }}
                            >
                              สัดส่วน: ก่อนกลางภาค {item.maxScores.pre_midterm} / กลางภาค{' '}
                              {item.maxScores.midterm} / หลังกลางภาค{' '}
                              {item.maxScores.post_midterm} / ปลายภาค{' '}
                              {item.maxScores.final}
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
                              <>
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
                                <button
                                  type="button"
                                  className="btn-secondary btn-danger-outline"
                                  onClick={() => void handleDelete(item)}
                                >
                                  ลบรายวิชา
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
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
