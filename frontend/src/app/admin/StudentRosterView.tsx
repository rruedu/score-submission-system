import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import type {
  ApiClient,
  BulkStudentRowInput,
  StudentRecord,
  StudentStatus,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import {
  downloadStudentTemplateCsv,
  downloadStudentTemplateXlsx,
} from '../../utils/importTemplates.js';
import {
  runWithPopup,
  showSuccessToast,
  withColdLoadingPopup,
} from '../../utils/popup.js';
import { parseSpreadsheetFile } from '../../utils/spreadsheet.js';
import { DownloadIcon } from '../Icons.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { getErrorMessage } from '../errors.js';
import { useAcademicTerms } from '../useAcademicTerms.js';

interface StudentRosterViewProps {
  api: ApiClient;
  token: string;
  onGoToTerms?: () => void;
}

interface ParsedStudentPreviewRow {
  rowNumber: number;
  studentCode: string;
  fullName: string;
  gradeLevel: string;
  room: string;
  seatNumber: number;
  status: StudentStatus;
  error: string | null;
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
  const initialCachedStudents = selectedTermId
    ? peekCached<StudentRecord[]>(api, cacheKeys.students(token, selectedTermId))
    : undefined;
  const [allStudents, setAllStudents] = useState<StudentRecord[]>(
    () => initialCachedStudents ?? [],
  );
  const [gradeFilter, setGradeFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [loading, setLoading] = useState(!initialCachedStudents);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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

  const [previewRows, setPreviewRows] = useState<ParsedStudentPreviewRow[]>([]);

  useEffect(() => {
    if (termsError) {
      setErrorMessage(termsError);
    }
  }, [termsError]);

  const loadStudents = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!selectedTermId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const cached = peekCached<StudentRecord[]>(
        api,
        cacheKeys.students(token, selectedTermId),
      );
      if (cached && !options?.manual) {
        setAllStudents(cached);
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!cached);
        setRefreshing(Boolean(cached));
      }
      setErrorMessage(null);
      try {
        const list = await withColdLoadingPopup(
          !cached || Boolean(options?.manual),
          options?.manual
            ? 'กำลังรีเฟรชทะเบียนนักเรียน...'
            : 'กำลังโหลดทะเบียนนักเรียน...',
          () =>
            api.listStudents({
              token,
              termId: selectedTermId,
            }),
        );
        setAllStudents(list);
        if (options?.manual) {
          showSuccessToast('อัปเดตทะเบียนนักเรียนล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error, 'โหลดทะเบียนนักเรียนไม่สำเร็จ'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token, selectedTermId],
  );

  const handleManualRefresh = async () => {
    await reloadTerms();
    await loadStudents({ manual: true });
  };

  useEffect(() => {
    if (!termsLoading) {
      void loadStudents();
    }
  }, [termsLoading, loadStudents]);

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

  const filteredStudents = useMemo(
    () =>
      allStudents.filter(
        (s) =>
          (!gradeFilter || s.gradeLevel === gradeFilter) &&
          (!roomFilter || s.room === roomFilter),
      ),
    [allStudents, gradeFilter, roomFilter],
  );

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
      await loadStudents();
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
      await loadStudents();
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
      await loadStudents();
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const parsed = await parseSpreadsheetFile(file);
      const existingCodes = new Set(allStudents.map((s) => s.studentCode));
      const seen = new Set<string>();

      const preview: ParsedStudentPreviewRow[] = parsed.rows.map((row) => {
        const code = (row.cells.studentCode ?? row.cells['รหัสนักเรียน'] ?? '').trim();
        const name = (row.cells.fullName ?? row.cells['ชื่อ-นามสกุล'] ?? '').trim();
        const grade = (row.cells.gradeLevel ?? row.cells['ระดับชั้น'] ?? '').trim();
        const rm = (row.cells.room ?? row.cells['ห้อง'] ?? '').trim();
        const seatRaw = row.cells.seatNumber ?? row.cells['เลขที่'] ?? '0';
        const seat = Number(seatRaw);
        const rawStatus = (row.cells.status ?? '').toLowerCase();
        const status: StudentStatus =
          rawStatus === 'withdrawn' ? 'withdrawn' : 'active';

        let error: string | null = null;
        if (!code || !name || !grade || !rm) {
          error = 'ข้อมูลรหัส/ชื่อ/ชั้น/ห้องไม่ครบถ้วน';
        } else if (!Number.isFinite(seat) || seat < 0) {
          error = 'เลขที่ไม่ถูกต้อง';
        } else if (existingCodes.has(code)) {
          error = `รหัสนักเรียน "${code}" ซ้ำในภาคเรียนนี้`;
        } else if (seen.has(code)) {
          error = `รหัสนักเรียน "${code}" ซ้ำกันในไฟล์`;
        }
        seen.add(code);

        return {
          rowNumber: row.rowNumber,
          studentCode: code,
          fullName: name,
          gradeLevel: grade,
          room: rm,
          seatNumber: Number.isFinite(seat) ? seat : 0,
          status,
          error,
        };
      });

      setPreviewRows(preview);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'ไม่สามารถอ่านไฟล์ทะเบียนนักเรียนได้'));
    }
  };

  const validPreviewRows = previewRows.filter((r) => !r.error);

  const handleCommitBulkImport = async () => {
    if (!selectedTermId || validPreviewRows.length === 0) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const rows: BulkStudentRowInput[] = validPreviewRows.map((r) => ({
      studentCode: r.studentCode,
      fullName: r.fullName,
      gradeLevel: r.gradeLevel,
      room: r.room,
      seatNumber: r.seatNumber,
      status: r.status,
    }));
    const res = await runWithPopup({
      loadingTitle: 'กำลังนำเข้าข้อมูลนักเรียน...',
      errorFallback: 'นำเข้านักเรียนไม่สำเร็จ',
      onError: setErrorMessage,
      task: () =>
        api.bulkImportStudents({
          token,
          termId: selectedTermId,
          rows,
        }),
    });
    if (res) {
      setPreviewRows([]);
      const msg = `นำเข้านักเรียนสำเร็จ ${res.importedCount} คน`;
      setStatusMessage(msg);
      showSuccessToast(msg);
      await loadStudents();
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

      <section className="card">
        <div className="row-between">
          <div>
            <h3>นำเข้านักเรียนแบบไฟล์ (.xlsx / .csv)</h3>
            <p className="subtitle">
              คอลัมน์ที่รองรับ: <code>studentCode</code>, <code>fullName</code>,{' '}
              <code>gradeLevel</code>, <code>room</code>, <code>seatNumber</code>
            </p>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => {
                downloadStudentTemplateXlsx();
                showSuccessToast('ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx) เรียบร้อยแล้ว');
              }}
            >
              <DownloadIcon className="ui-icon-sm" />
              <span>ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)</span>
            </button>
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => {
                downloadStudentTemplateCsv();
                showSuccessToast('ดาวน์โหลดไฟล์ตัวอย่าง (.csv) เรียบร้อยแล้ว');
              }}
            >
              <DownloadIcon className="ui-icon-sm" />
              <span>ดาวน์โหลดไฟล์ตัวอย่าง (.csv)</span>
            </button>
          </div>
        </div>
        <label className="field">
          <span>นำเข้าไฟล์ข้อมูลนักเรียน (.xlsx / .csv)</span>
          <input type="file" accept=".xlsx,.csv" onChange={handleFileChange} />
        </label>

        {previewRows.length > 0 && (
          <div className="stack" style={{ marginTop: '1rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>แถว</th>
                  <th>รหัส</th>
                  <th>ชื่อ-นามสกุล</th>
                  <th>ชั้น/ห้อง</th>
                  <th>เลขที่</th>
                  <th>ผลตรวจ</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={row.rowNumber} className={row.error ? 'row-error' : ''}>
                    <td>{row.rowNumber}</td>
                    <td>{row.studentCode}</td>
                    <td>{row.fullName}</td>
                    <td>
                      {row.gradeLevel}/{row.room}
                    </td>
                    <td>{row.seatNumber}</td>
                    <td>{row.error ?? 'พร้อมนำเข้า'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={validPreviewRows.length === 0}
                onClick={() => void handleCommitBulkImport()}
              >
                ยืนยันนำเข้านักเรียน
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setPreviewRows([])}
              >
                ยกเลิกพรีวิว
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <h3>ทะเบียนนักเรียน ({filteredStudents.length})</h3>
          <div className="row-actions">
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
          <table className="data-table">
            <thead>
              <tr>
                <th>รหัส</th>
                <th>ชื่อ-นามสกุล</th>
                <th>ชั้น/ห้อง</th>
                <th>เลขที่</th>
                <th>สถานะ</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {filteredStudents.map((student) => (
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
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
