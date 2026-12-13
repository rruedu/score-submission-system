import { useMemo, useState, type FormEvent } from 'react';
import type {
  ApiClient,
  StudentPasswordStatus,
  StudentRecord,
} from '@shared/index.js';
import {
  validateStudentImportRows,
  type ParsedStudentPreviewRow,
} from '../../utils/importTemplates.js';
import {
  confirmDialog,
  runWithPopup,
  showSuccessToast,
} from '../../utils/popup.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import {
  confirmAndResetStudentPassword,
  StudentPasswordStatusBadge,
} from '../studentPasswordReset.js';
import { useAcademicTerms } from '../useAcademicTerms.js';
import { useCachedQuery } from '../useCachedQuery.js';
import { BulkImportCard } from './BulkImportCard.js';

interface StudentRosterViewProps {
  api: ApiClient;
  token: string;
  onGoToTerms?: () => void;
}

export function StudentRosterView({
  api,
  token,
  onGoToTerms,
}: StudentRosterViewProps) {
  const {
    terms,
    selectedTermId,
    setSelectedTermId,
    termsLoading,
    termsError,
    reloadTerms,
  } = useAcademicTerms(api, token);
  const studentsQuery = useCachedQuery(
    api,
    'listStudents',
    !termsLoading && selectedTermId ? [{ token, termId: selectedTermId }] : null,
    {
      loadingTitle: 'กำลังโหลดทะเบียนนักเรียน...',
      refreshTitle: 'กำลังรีเฟรชทะเบียนนักเรียน...',
      refreshSuccessToast: 'อัปเดตทะเบียนนักเรียนล่าสุดแล้ว',
      errorFallback: 'โหลดทะเบียนนักเรียนไม่สำเร็จ',
    },
  );
  const allStudents = studentsQuery.data ?? [];
  const selectedTerm = terms.find((t) => t.id === selectedTermId);
  const isSelectedTermActive = Boolean(selectedTerm?.isActive);
  const studentAccountsQuery = useCachedQuery(
    api,
    'listStudentAccounts',
    !termsLoading && isSelectedTermActive ? [token] : null,
    {
      errorFallback: 'โหลดสถานะรหัสผ่านนักเรียนไม่สำเร็จ',
      silent: true,
    },
  );
  const passwordStatusByCode = useMemo(() => {
    const map = new Map<string, StudentPasswordStatus>();
    for (const item of studentAccountsQuery.data?.items ?? []) {
      map.set(item.studentCode, item.passwordStatus);
    }
    return map;
  }, [studentAccountsQuery.data]);
  const loading = studentsQuery.loading;
  const refreshing = studentsQuery.refreshing;
  const [gradeFilter, setGradeFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [copySourceTermId, setCopySourceTermId] = useState('');
  const [actionError, setErrorMessage] = useState<string | null>(null);
  const errorMessage =
    actionError ??
    studentsQuery.error ??
    studentAccountsQuery.error ??
    termsError;
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [studentCode, setStudentCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [room, setRoom] = useState('');
  const [seatNumber, setSeatNumber] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStudentCode, setEditStudentCode] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editGradeLevel, setEditGradeLevel] = useState('');
  const [editRoom, setEditRoom] = useState('');
  const [editSeatNumber, setEditSeatNumber] = useState('');

  const loadStudents = studentsQuery.reload;

  const reloadRosterAndAccounts = async (options?: { manual?: boolean }) => {
    await loadStudents(options);
    if (isSelectedTermActive) {
      await studentAccountsQuery.reload();
    }
  };

  const handleManualRefresh = async () => {
    setErrorMessage(null);
    await reloadTerms();
    await reloadRosterAndAccounts({ manual: true });
  };

  const handleResetStudentPassword = async (student: StudentRecord) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const didReset = await confirmAndResetStudentPassword({
      api,
      token,
      studentCode: student.studentCode,
      fullName: student.fullName,
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
    });
    if (didReset) {
      await studentAccountsQuery.reload();
    }
  };

  const distinctGrades = useMemo(
    () => [...new Set(allStudents.map((s) => s.gradeLevel))].sort(),
    [allStudents],
  );
  const distinctRooms = useMemo(
    () =>
      [...new Set(allStudents.map((s) => s.room))].sort((a, b) =>
        a.localeCompare(b, 'th', { numeric: true }),
      ),
    [allStudents],
  );

  const otherTerms = useMemo(
    () => terms.filter((t) => t.id !== selectedTermId),
    [terms, selectedTermId],
  );
  const effectiveCopySourceTermId = otherTerms.some(
    (t) => t.id === copySourceTermId,
  )
    ? copySourceTermId
    : (otherTerms[0]?.id ?? '');

  const filteredStudents = useMemo(() => {
    const query = studentSearch.trim().toLowerCase();
    return allStudents.filter(
      (s) =>
        (!gradeFilter || s.gradeLevel === gradeFilter) &&
        (!roomFilter || s.room === roomFilter) &&
        (!query ||
          s.studentCode.toLowerCase().includes(query) ||
          s.fullName.toLowerCase().includes(query)),
    );
  }, [allStudents, gradeFilter, roomFilter, studentSearch]);

  const handleCopyFromTerm = async () => {
    if (!selectedTermId || !effectiveCopySourceTermId) {
      return;
    }
    const sourceTerm = terms.find((t) => t.id === effectiveCopySourceTermId);
    const targetTerm = terms.find((t) => t.id === selectedTermId);
    const confirmed = await confirmDialog(
      `คัดลอกนักเรียนจากภาคเรียน ${sourceTerm?.displayLabel ?? ''}?`,
      `ระบบจะคัดลอกนักเรียนสถานะกำลังเรียนทั้งหมดไปยังภาคเรียน ${targetTerm?.displayLabel ?? ''} โดยข้ามรหัสนักเรียนที่มีอยู่แล้ว`,
      'ยืนยันคัดลอกนักเรียน',
    );
    if (!confirmed) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const res = await runWithPopup({
      loadingTitle: 'กำลังคัดลอกทะเบียนนักเรียน...',
      errorFallback: 'คัดลอกทะเบียนนักเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      task: () =>
        api.copyStudentsFromTerm({
          token,
          sourceTermId: effectiveCopySourceTermId,
          targetTermId: selectedTermId,
        }),
    });
    if (res) {
      const msg =
        res.skippedCount > 0
          ? `คัดลอกนักเรียนสำเร็จ ${res.copiedCount} คน (ข้ามรหัสซ้ำ ${res.skippedCount} คน)`
          : `คัดลอกนักเรียนสำเร็จ ${res.copiedCount} คน`;
      setStatusMessage(msg);
      showSuccessToast(msg);
      await reloadRosterAndAccounts();
    }
  };

  const handleAddStudent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTermId) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const created = await runWithPopup({
      loadingTitle: 'กำลังเพิ่มข้อมูลนักเรียน...',
      successTitle: 'เพิ่มข้อมูลนักเรียนเรียบร้อยแล้ว',
      errorFallback: 'ไม่สามารถเพิ่มนักเรียนได้',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.upsertStudent({
          token,
          termId: selectedTermId,
          studentCode,
          fullName,
          gradeLevel,
          room,
          seatNumber: Number(seatNumber || '0'),
          status: 'active',
        }),
    });
    if (created) {
      setStudentCode('');
      setFullName('');
      setSeatNumber('');
      await reloadRosterAndAccounts();
    }
  };

  const handleSaveStudentEdit = async (student: StudentRecord) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังแก้ไขข้อมูลนักเรียน...',
      successTitle: 'แก้ไขข้อมูลนักเรียนเรียบร้อยแล้ว',
      errorFallback: 'แก้ไขข้อมูลนักเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.upsertStudent({
          token,
          studentId: student.id,
          termId: student.termId,
          studentCode: editStudentCode,
          fullName: editFullName,
          gradeLevel: editGradeLevel,
          room: editRoom,
          seatNumber: Number(editSeatNumber || '0'),
          status: student.status,
        }),
    });
    if (updated) {
      setEditingId(null);
      await reloadRosterAndAccounts();
    }
  };

  const handleToggleStatus = async (student: StudentRecord) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังอัปเดตสถานะนักเรียน...',
      successTitle: 'อัปเดตสถานะนักเรียนแล้ว',
      errorFallback: 'อัปเดตสถานะนักเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.upsertStudent({
          token,
          studentId: student.id,
          termId: student.termId,
          studentCode: student.studentCode,
          fullName: student.fullName,
          gradeLevel: student.gradeLevel,
          room: student.room,
          seatNumber: student.seatNumber,
          status: student.status === 'active' ? 'withdrawn' : 'active',
        }),
    });
    if (updated) {
      await reloadRosterAndAccounts();
    }
  };

  if (terms.length === 0 && !termsLoading && !loading) {
    return (
      <section className="card">
        <h2>ทะเบียนนักเรียนกลาง</h2>
        {errorMessage ? (
          <div className="alert alert-error" role="alert">
            {errorMessage}
          </div>
        ) : (
          <div className="stack">
            <p className="subtitle">
              ยังไม่มีภาคเรียนในระบบ กรุณาสร้างภาคเรียนในเมนู &quot;ภาคเรียนและช่วงคะแนน&quot; ก่อน
              จึงจะเพิ่มหรือนำเข้านักเรียนได้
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

  if (termsLoading) {
    return <LoadingCard message="กำลังโหลดทะเบียนนักเรียน..." />;
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2>ทะเบียนนักเรียนกลาง</h2>
            <RefreshingPill visible={refreshing} />
          </div>
          <div className="row-actions" style={{ alignItems: 'flex-end' }}>
            <label className="field">
              <span>ภาคเรียน</span>
              <select
                value={selectedTermId}
                onChange={(e) => {
                  setSelectedTermId(e.target.value);
                  setGradeFilter('');
                  setRoomFilter('');
                }}
              >
                {terms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.displayLabel} {term.isActive ? '(ปัจจุบัน)' : ''}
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

        <form onSubmit={handleAddStudent} className="grid-form">
          <label className="field">
            <span>รหัสนักเรียน</span>
            <input
              type="text"
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>ชื่อ-นามสกุลนักเรียน</span>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>ระดับชั้น</span>
            <input
              type="text"
              placeholder="เช่น ม.1"
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>ห้อง</span>
            <input
              type="text"
              placeholder="เช่น 1"
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>เลขที่</span>
            <input
              type="number"
              min="0"
              value={seatNumber}
              onChange={(e) => setSeatNumber(e.target.value)}
              required
            />
          </label>
          <div className="form-action-end">
            <button type="submit" className="btn-primary">
              เพิ่มนักเรียน
            </button>
          </div>
        </form>
      </section>

      {otherTerms.length > 0 && (
        <section className="card">
          <div className="row-between">
            <div>
              <h3 style={{ margin: 0 }}>คัดลอกนักเรียนจากภาคเรียนอื่น</h3>
              <p className="subtitle" style={{ margin: '0.2rem 0 0 0' }}>
                ดึงรายชื่อนักเรียนที่กำลังเรียน (ไม่รวมนักเรียนย้ายออก) จากภาคเรียนก่อนหน้ามาใส่ภาคเรียนนี้ในคลิกเดียว
              </p>
            </div>
            <div className="row-actions" style={{ alignItems: 'flex-end' }}>
              <label className="field">
                <span>ภาคเรียนต้นทาง</span>
                <select
                  value={effectiveCopySourceTermId}
                  onChange={(e) => setCopySourceTermId(e.target.value)}
                >
                  {otherTerms.map((term) => (
                    <option key={term.id} value={term.id}>
                      {term.displayLabel}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleCopyFromTerm()}
              >
                คัดลอกนักเรียนที่กำลังเรียน
              </button>
            </div>
          </div>
        </section>
      )}

      <BulkImportCard<ParsedStudentPreviewRow>
        title="นำเข้านักเรียนแบบไฟล์ (.xlsx / .csv)"
        supportedColumns={[
          'studentCode',
          'fullName',
          'gradeLevel',
          'room',
          'seatNumber',
        ]}
        templateKind="students"
        fileInputLabel="นำเข้าไฟล์ข้อมูลนักเรียน (.xlsx / .csv)"
        readErrorFallback="ไม่สามารถอ่านไฟล์ทะเบียนนักเรียนได้"
        previewColumns={[
          { header: 'รหัส', render: (row) => row.studentCode },
          { header: 'ชื่อ-นามสกุล', render: (row) => row.fullName },
          {
            header: 'ชั้น/ห้อง',
            render: (row) => `${row.gradeLevel}/${row.room}`,
          },
          { header: 'เลขที่', render: (row) => row.seatNumber },
        ]}
        resultColumnLabel="ผลตรวจ"
        confirmLabel="ยืนยันนำเข้านักเรียน"
        loadingTitle="กำลังนำเข้าข้อมูลนักเรียน..."
        commitErrorFallback="นำเข้านักเรียนไม่สำเร็จ"
        formatSuccessMessage={(count) => `นำเข้านักเรียนสำเร็จ ${count} คน`}
        canCommit={Boolean(selectedTermId)}
        parseRows={(rows) =>
          validateStudentImportRows(
            rows,
            new Set(allStudents.map((s) => s.studentCode)),
          )
        }
        onCommit={(validRows) =>
          api.bulkImportStudents({
            token,
            termId: selectedTermId,
            rows: validRows.map((r) => ({
              studentCode: r.studentCode,
              fullName: r.fullName,
              gradeLevel: r.gradeLevel,
              room: r.room,
              seatNumber: r.seatNumber,
              status: r.status,
            })),
          })
        }
        onError={setErrorMessage}
        onStatus={setStatusMessage}
        onImported={() => reloadRosterAndAccounts()}
      />

      <section className="card">
        <div className="row-between">
          <h3>
            ทะเบียนนักเรียน ({filteredStudents.length}
            {studentSearch.trim() || gradeFilter || roomFilter
              ? ` / ${allStudents.length}`
              : ''}
            )
          </h3>
          <div className="row-actions">
            <label className="field" style={{ minWidth: '200px' }}>
              <span>ค้นหานักเรียน</span>
              <input
                type="search"
                placeholder="พิมพ์รหัส หรือ ชื่อ-นามสกุล..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
            </label>
            <label className="field">
              <span>กรองระดับชั้น</span>
              <select
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value)}
              >
                <option value="">ทุกชั้น</option>
                {distinctGrades.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>กรองห้อง</span>
              <select
                value={roomFilter}
                onChange={(e) => setRoomFilter(e.target.value)}
              >
                <option value="">ทุกห้อง</option>
                {distinctRooms.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loading ? (
          <p>กำลังโหลด...</p>
        ) : filteredStudents.length === 0 ? (
          <p className="subtitle">ยังไม่มีข้อมูลนักเรียนในเงื่อนไขที่เลือก</p>
        ) : (
          <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>รหัส</th>
                <th>ชื่อ-นามสกุล</th>
                <th>ชั้น/ห้อง</th>
                <th>เลขที่</th>
                <th>สถานะ</th>
                <th>รหัสผ่านนักเรียน</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {filteredStudents.map((student) => {
                const passwordStatus = passwordStatusByCode.get(
                  student.studentCode.trim(),
                );
                const passwordStatusCell = (
                  <td>
                    {isSelectedTermActive && student.status === 'active' ? (
                      passwordStatus ? (
                        <StudentPasswordStatusBadge status={passwordStatus} />
                      ) : studentAccountsQuery.loading ? (
                        <span className="subtitle">กำลังโหลด...</span>
                      ) : (
                        '-'
                      )
                    ) : (
                      '-'
                    )}
                  </td>
                );
                return (
                <tr key={student.id}>
                  {editingId === student.id ? (
                    <>
                      <td>
                        <input
                          type="text"
                          aria-label="แก้ไขรหัสนักเรียน"
                          value={editStudentCode}
                          onChange={(e) => setEditStudentCode(e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-label="แก้ไขชื่อนักเรียน"
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                        />
                      </td>
                      <td>
                        <div className="row-actions">
                          <input
                            type="text"
                            aria-label="แก้ไขระดับชั้น"
                            style={{ width: '64px' }}
                            value={editGradeLevel}
                            onChange={(e) => setEditGradeLevel(e.target.value)}
                          />
                          <input
                            type="text"
                            aria-label="แก้ไขห้อง"
                            style={{ width: '56px' }}
                            value={editRoom}
                            onChange={(e) => setEditRoom(e.target.value)}
                          />
                        </div>
                      </td>
                      <td>
                        <input
                          type="number"
                          aria-label="แก้ไขเลขที่"
                          style={{ width: '64px' }}
                          value={editSeatNumber}
                          onChange={(e) => setEditSeatNumber(e.target.value)}
                        />
                      </td>
                      <td>
                        <span
                          className={
                            student.status === 'active'
                              ? 'badge badge-success'
                              : 'badge badge-muted'
                          }
                        >
                          {student.status === 'active' ? 'กำลังเรียน' : 'ย้ายออกแล้ว'}
                        </span>
                      </td>
                      {passwordStatusCell}
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() => void handleSaveStudentEdit(student)}
                          >
                            บันทึก
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => setEditingId(null)}
                          >
                            ยกเลิก
                          </button>
                        </div>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>{student.studentCode}</td>
                      <td>{student.fullName}</td>
                      <td>
                        {student.gradeLevel}/{student.room}
                      </td>
                      <td>{student.seatNumber}</td>
                      <td>
                        <span
                          className={
                            student.status === 'active'
                              ? 'badge badge-success'
                              : 'badge badge-muted'
                          }
                        >
                          {student.status === 'active' ? 'กำลังเรียน' : 'ย้ายออกแล้ว'}
                        </span>
                      </td>
                      {passwordStatusCell}
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => {
                              setEditingId(student.id);
                              setEditStudentCode(student.studentCode);
                              setEditFullName(student.fullName);
                              setEditGradeLevel(student.gradeLevel);
                              setEditRoom(student.room);
                              setEditSeatNumber(String(student.seatNumber));
                            }}
                          >
                            แก้ไข
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => void handleToggleStatus(student)}
                          >
                            {student.status === 'active' ? 'ย้ายออก' : 'คืนสถานะปกติ'}
                          </button>
                          {isSelectedTermActive && student.status === 'active' && (
                            <button
                              type="button"
                              className="btn-secondary"
                              aria-label={`รีเซ็ตรหัสผ่าน ${student.studentCode} ${student.fullName}`}
                              onClick={() =>
                                void handleResetStudentPassword(student)
                              }
                            >
                              รีเซ็ตรหัสผ่าน
                            </button>
                          )}
                        </div>
                      </td>
                    </>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  );
}
