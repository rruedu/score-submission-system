import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import type {
  AcademicTerm,
  ApiClient,
  BulkStudentRowInput,
  StudentRecord,
  StudentStatus,
} from '@shared/index.js';
import { parseSpreadsheetFile } from '../../utils/spreadsheet.js';
import { getErrorMessage } from '../errors.js';

interface StudentRosterViewProps {
  api: ApiClient;
  token: string;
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

export function StudentRosterView({ api, token }: StudentRosterViewProps) {
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [gradeFilter, setGradeFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [studentCode, setStudentCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [room, setRoom] = useState('');
  const [seatNumber, setSeatNumber] = useState('');

  const [previewRows, setPreviewRows] = useState<ParsedStudentPreviewRow[]>([]);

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

  const loadStudents = useCallback(async () => {
    if (!selectedTermId) {
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      const list = await api.listStudents({
        token,
        termId: selectedTermId,
        gradeLevel: gradeFilter || undefined,
        room: roomFilter || undefined,
      });
      setStudents(list);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'โหลดรายชื่อนักเรียนไม่สำเร็จ'));
    } finally {
      setLoading(false);
    }
  }, [api, token, selectedTermId, gradeFilter, roomFilter]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const distinctGrades = useMemo(
    () => [...new Set(students.map((s) => s.gradeLevel))].sort(),
    [students],
  );
  const distinctRooms = useMemo(
    () =>
      [...new Set(students.map((s) => s.room))].sort((a, b) =>
        a.localeCompare(b, 'th', { numeric: true }),
      ),
    [students],
  );

  const handleAddStudent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTermId) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await api.upsertStudent({
        token,
        termId: selectedTermId,
        studentCode,
        fullName,
        gradeLevel,
        room,
        seatNumber: Number(seatNumber || '0'),
        status: 'active',
      });
      setStudentCode('');
      setFullName('');
      setSeatNumber('');
      setStatusMessage('เพิ่มข้อมูลนักเรียนเรียบร้อยแล้ว');
      await loadStudents();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'ไม่สามารถเพิ่มนักเรียนได้'));
    }
  };

  const handleToggleStatus = async (student: StudentRecord) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await api.upsertStudent({
        token,
        studentId: student.id,
        termId: student.termId,
        studentCode: student.studentCode,
        fullName: student.fullName,
        gradeLevel: student.gradeLevel,
        room: student.room,
        seatNumber: student.seatNumber,
        status: student.status === 'active' ? 'withdrawn' : 'active',
      });
      await loadStudents();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'อัปเดตสถานะนักเรียนไม่สำเร็จ'));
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
      const existingCodes = new Set(students.map((s) => s.studentCode));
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
      setErrorMessage(getErrorMessage(error, 'ไม่สามารถอ่านไฟล์รายชื่อนักเรียนได้'));
    }
  };

  const hasPreviewErrors = previewRows.some((r) => Boolean(r.error));

  const handleCommitBulkImport = async () => {
    if (!selectedTermId || previewRows.length === 0 || hasPreviewErrors) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const rows: BulkStudentRowInput[] = previewRows.map((r) => ({
      studentCode: r.studentCode,
      fullName: r.fullName,
      gradeLevel: r.gradeLevel,
      room: r.room,
      seatNumber: r.seatNumber,
      status: r.status,
    }));
    try {
      const res = await api.bulkImportStudents({
        token,
        termId: selectedTermId,
        rows,
      });
      setPreviewRows([]);
      setStatusMessage(`นำเข้านักเรียนสำเร็จ ${res.importedCount} คน`);
      await loadStudents();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'นำเข้านักเรียนไม่สำเร็จ'));
    }
  };

  if (terms.length === 0 && !loading) {
    return (
      <section className="card">
        <h2>ทะเบียนนักเรียนกลาง</h2>
        <p className="subtitle">กรุณาสร้างภาคเรียนในเมนู "ภาคเรียนและช่วงคะแนน" ก่อน</p>
      </section>
    );
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <h2>ทะเบียนนักเรียนกลาง</h2>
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
        <h3>นำเข้านักเรียนแบบไฟล์ (.xlsx / .csv)</h3>
        <p className="subtitle">
          คอลัมน์ที่รองรับ: <code>studentCode</code>, <code>fullName</code>,{' '}
          <code>gradeLevel</code>, <code>room</code>, <code>seatNumber</code>
        </p>
        <label className="field">
          <span>นำเข้าไฟล์รายชื่อนักเรียน (.xlsx / .csv)</span>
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
                disabled={hasPreviewErrors}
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
          <h3>รายชื่อนักเรียน ({students.length})</h3>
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
        ) : students.length === 0 ? (
          <p className="subtitle">ยังไม่มีรายชื่อนักเรียนในเงื่อนไขที่เลือก</p>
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
              {students.map((student) => (
                <tr key={student.id}>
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
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void handleToggleStatus(student)}
                    >
                      {student.status === 'active' ? 'ย้ายออก' : 'คืนสถานะปกติ'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
