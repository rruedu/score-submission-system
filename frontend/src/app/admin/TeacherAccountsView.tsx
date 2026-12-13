import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AUTH_LIMITS,
  type AccountStatus,
  type ApiClient,
  type BulkTeacherRowInput,
  type SignatureDirectory,
  type TeacherAccountSummary,
} from '@shared/index.js';
import { cacheKeys, peekCached } from '../../api/dataCache.js';
import {
  downloadTeacherTemplateCsv,
  downloadTeacherTemplateXlsx,
} from '../../utils/importTemplates.js';
import {
  runWithPopup,
  showSuccessToast,
  withColdLoadingPopup,
} from '../../utils/popup.js';
import { parseSpreadsheetFile } from '../../utils/spreadsheet.js';
import { DownloadIcon } from '../Icons.js';
import { RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { SignaturePadEditor } from '../SignaturePadEditor.js';
import { getErrorMessage } from '../errors.js';

interface TeacherAccountsViewProps {
  api: ApiClient;
  token: string;
}

interface ParsedTeacherPreviewRow {
  rowNumber: number;
  username: string;
  fullName: string;
  password: string;
  status: AccountStatus;
  error: string | null;
}

export function TeacherAccountsView({ api, token }: TeacherAccountsViewProps) {
  const initialCached = peekCached<TeacherAccountSummary[]>(
    api,
    cacheKeys.teachers(token),
  );
  const initialCachedSignatures = peekCached<SignatureDirectory>(
    api,
    cacheKeys.signatures(token),
  );
  const [teachers, setTeachers] = useState<TeacherAccountSummary[]>(
    () => initialCached ?? [],
  );
  const [signaturesByTeacherId, setSignaturesByTeacherId] = useState<
    Record<string, string | null>
  >(() => {
    const map: Record<string, string | null> = {};
    for (const item of initialCachedSignatures?.teachers ?? []) {
      map[item.teacherId] = item.signatureDataUrl;
    }
    return map;
  });
  const [loading, setLoading] = useState(!initialCached);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [initialPassword, setInitialPassword] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [signingTeacherId, setSigningTeacherId] = useState<string | null>(null);
  const [draftSignatureDataUrl, setDraftSignatureDataUrl] = useState<
    string | null
  >(null);

  const [previewRows, setPreviewRows] = useState<ParsedTeacherPreviewRow[]>([]);

  const loadTeachers = useCallback(
    async (options?: { manual?: boolean }) => {
      const cached = peekCached<TeacherAccountSummary[]>(
        api,
        cacheKeys.teachers(token),
      );
      if (cached && !options?.manual) {
        setTeachers(cached);
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(!cached);
        setRefreshing(Boolean(cached));
      }
      setErrorMessage(null);
      try {
        const [list, sigDir] = await withColdLoadingPopup(
          !cached || Boolean(options?.manual),
          options?.manual ? 'กำลังรีเฟรชข้อมูลครู...' : 'กำลังโหลดข้อมูลครู...',
          () =>
            Promise.all([
              api.listTeachers(token),
              api.getSignatureDirectory(token),
            ]),
        );
        setTeachers(list);
        const nextMap: Record<string, string | null> = {};
        for (const item of sigDir.teachers) {
          nextMap[item.teacherId] = item.signatureDataUrl;
        }
        setSignaturesByTeacherId(nextMap);
        if (options?.manual) {
          showSuccessToast('อัปเดตข้อมูลครูล่าสุดแล้ว');
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error, 'โหลดรายชื่อครูไม่สำเร็จ'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, token],
  );

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const created = await runWithPopup({
      loadingTitle: 'กำลังเพิ่มบัญชีครู...',
      successTitle: 'เพิ่มบัญชีครูเรียบร้อยแล้ว',
      errorFallback: 'ไม่สามารถเพิ่มบัญชีครูได้',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.createTeacher({
          token,
          username,
          fullName,
          initialPassword,
        }),
    });
    if (created) {
      setUsername('');
      setFullName('');
      setInitialPassword('');
      await loadTeachers();
    }
  };

  const handleToggleStatus = async (teacher: TeacherAccountSummary) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const nextStatus: AccountStatus =
      teacher.status === 'active' ? 'disabled' : 'active';
    const updated = await runWithPopup({
      loadingTitle: 'กำลังอัปเดตสถานะบัญชีครู...',
      successTitle: 'อัปเดตสถานะบัญชีครูแล้ว',
      errorFallback: 'อัปเดตสถานะบัญชีครูไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.updateTeacher({
          token,
          teacherId: teacher.id,
          fullName: teacher.fullName,
          status: nextStatus,
        }),
    });
    if (updated) {
      await loadTeachers();
    }
  };

  const handleSaveName = async (teacher: TeacherAccountSummary) => {
    setErrorMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังบันทึกชื่อครู...',
      successTitle: 'แก้ไขชื่อครูเรียบร้อยแล้ว',
      errorFallback: 'แก้ไขชื่อครูไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.updateTeacher({
          token,
          teacherId: teacher.id,
          fullName: editFullName,
          status: teacher.status,
        }),
    });
    if (updated) {
      setEditingId(null);
      await loadTeachers();
    }
  };

  const handleResetPassword = async (teacherId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const ok = await runWithPopup({
      loadingTitle: 'กำลังรีเซ็ตรหัสผ่านครู...',
      successTitle: 'รีเซ็ตรหัสผ่านครูเรียบร้อยแล้ว',
      errorFallback: 'รีเซ็ตรหัสผ่านไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: async () => {
        await api.resetTeacherPassword({
          token,
          teacherId,
          newPassword: resetPasswordValue,
        });
        return true;
      },
    });
    if (ok) {
      setResettingId(null);
      setResetPasswordValue('');
    }
  };

  const handleSaveTeacherSignature = async (teacherId: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const updated = await runWithPopup({
      loadingTitle: 'กำลังบันทึกลายเซ็นครู...',
      successTitle: draftSignatureDataUrl
        ? 'บันทึกลายเซ็นครูเรียบร้อยแล้ว'
        : 'ลบลายเซ็นครูเรียบร้อยแล้ว',
      errorFallback: 'บันทึกลายเซ็นครูไม่สำเร็จ',
      onError: setErrorMessage,
      onSuccess: setStatusMessage,
      task: () =>
        api.updateTeacherSignature({
          token,
          teacherId,
          signatureDataUrl: draftSignatureDataUrl,
        }),
    });
    if (updated) {
      setSignaturesByTeacherId((prev) => ({
        ...prev,
        [teacherId]: updated.signatureDataUrl,
      }));
      setSigningTeacherId(null);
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
      const existingUsernames = new Set(teachers.map((t) => t.username));
      const seen = new Set<string>();

      const preview: ParsedTeacherPreviewRow[] = parsed.rows.map((row) => {
        const u = (row.cells.username ?? row.cells['ชื่อผู้ใช้'] ?? '').trim();
        const f = (row.cells.fullName ?? row.cells.full_name ?? row.cells['ชื่อ-นามสกุล'] ?? '').trim();
        const p = row.cells.password ?? row.cells['รหัสผ่าน'] ?? '';
        const rawStatus = (row.cells.status ?? '').toLowerCase();
        const status: AccountStatus = rawStatus === 'disabled' ? 'disabled' : 'active';

        let error: string | null = null;
        if (!u || !f) {
          error = 'ข้อมูลชื่อผู้ใช้หรือชื่อ-นามสกุลไม่ครบ';
        } else if (p.length < AUTH_LIMITS.MIN_PASSWORD_LENGTH) {
          error = `รหัสผ่านต้องมีอย่างน้อย ${AUTH_LIMITS.MIN_PASSWORD_LENGTH} ตัวอักษร`;
        } else if (existingUsernames.has(u)) {
          error = `ชื่อผู้ใช้ "${u}" ซ้ำกับบัญชีที่มีอยู่`;
        } else if (seen.has(u)) {
          error = `ชื่อผู้ใช้ "${u}" ซ้ำกันในไฟล์`;
        }
        seen.add(u);

        return {
          rowNumber: row.rowNumber,
          username: u,
          fullName: f,
          password: p,
          status,
          error,
        };
      });

      setPreviewRows(preview);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, 'ไม่สามารถอ่านไฟล์ได้'));
    }
  };

  const validPreviewRows = previewRows.filter((row) => !row.error);

  const handleCommitBulkImport = async () => {
    if (validPreviewRows.length === 0) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    const rows: BulkTeacherRowInput[] = validPreviewRows.map((row) => ({
      username: row.username,
      fullName: row.fullName,
      password: row.password,
      status: row.status,
    }));
    const res = await runWithPopup({
      loadingTitle: 'กำลังนำเข้าบัญชีครู...',
      errorFallback: 'นำเข้าบัญชีครูไม่สำเร็จ',
      onError: setErrorMessage,
      task: () => api.bulkImportTeachers({ token, rows }),
    });
    if (res) {
      setPreviewRows([]);
      const msg = `นำเข้าบัญชีครูสำเร็จ ${res.importedCount} บัญชี`;
      setStatusMessage(msg);
      showSuccessToast(msg);
      await loadTeachers();
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between">
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2>จัดการบัญชีครู</h2>
            <RefreshingPill visible={refreshing} />
          </div>
          <RefreshButton
            onClick={() => void loadTeachers({ manual: true })}
            disabled={loading || refreshing}
          />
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

        <form onSubmit={handleCreate} className="grid-form">
          <label className="field">
            <span>ชื่อผู้ใช้ครู</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>ชื่อ-นามสกุลครู</span>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>รหัสผ่านเริ่มต้น</span>
            <input
              type="password"
              value={initialPassword}
              onChange={(e) => setInitialPassword(e.target.value)}
              required
            />
          </label>
          <div className="form-action-end">
            <button type="submit" className="btn-primary">
              เพิ่มบัญชีครู
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="row-between">
          <div>
            <h3>นำเข้าบัญชีครูแบบไฟล์ (.xlsx / .csv)</h3>
            <p className="subtitle">
              คอลัมน์ที่รองรับ: <code>username</code>, <code>fullName</code>,{' '}
              <code>password</code>
            </p>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="btn-secondary btn-compact"
              onClick={() => {
                downloadTeacherTemplateXlsx();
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
                downloadTeacherTemplateCsv();
                showSuccessToast('ดาวน์โหลดไฟล์ตัวอย่าง (.csv) เรียบร้อยแล้ว');
              }}
            >
              <DownloadIcon className="ui-icon-sm" />
              <span>ดาวน์โหลดไฟล์ตัวอย่าง (.csv)</span>
            </button>
          </div>
        </div>
        <label className="field">
          <span>นำเข้าไฟล์บัญชีครู (.xlsx / .csv)</span>
          <input type="file" accept=".xlsx,.csv" onChange={handleFileChange} />
        </label>

        {previewRows.length > 0 && (
          <div className="stack" style={{ marginTop: '1rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>แถว</th>
                  <th>ชื่อผู้ใช้</th>
                  <th>ชื่อ-นามสกุล</th>
                  <th>ผลการตรวจสอบ</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={row.rowNumber} className={row.error ? 'row-error' : ''}>
                    <td>{row.rowNumber}</td>
                    <td>{row.username}</td>
                    <td>{row.fullName}</td>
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
                ยืนยันนำเข้าบัญชีครู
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
        <h3>รายชื่อบัญชีครูทั้งหมด ({teachers.length})</h3>
        {loading ? (
          <p>กำลังโหลดข้อมูล...</p>
        ) : teachers.length === 0 ? (
          <p className="subtitle">ยังไม่มีบัญชีครูในระบบ</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>ชื่อผู้ใช้</th>
                <th>ชื่อ-นามสกุล</th>
                <th>สถานะ</th>
                <th>ลายเซ็น</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {teachers.map((teacher) => {
                const teacherSig = signaturesByTeacherId[teacher.id] ?? null;
                return (
                <tr key={teacher.id}>
                  <td>{teacher.username}</td>
                  <td>
                    {editingId === teacher.id ? (
                      <div className="row-actions">
                        <input
                          type="text"
                          aria-label="แก้ไขชื่อ-นามสกุล"
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => void handleSaveName(teacher)}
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
                    ) : (
                      teacher.fullName
                    )}
                  </td>
                  <td>
                    <span
                      className={
                        teacher.status === 'active'
                          ? 'badge badge-success'
                          : 'badge badge-muted'
                      }
                    >
                      {teacher.status === 'active' ? 'ใช้งานอยู่' : 'ปิดใช้งาน'}
                    </span>
                  </td>
                  <td>
                    <span
                      className={
                        teacherSig ? 'badge badge-success' : 'badge badge-muted'
                      }
                    >
                      {teacherSig ? 'มีลายเซ็น' : 'ยังไม่มี'}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setEditingId(teacher.id);
                          setEditFullName(teacher.fullName);
                        }}
                      >
                        แก้ไขชื่อ
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          if (signingTeacherId === teacher.id) {
                            setSigningTeacherId(null);
                          } else {
                            setSigningTeacherId(teacher.id);
                            setDraftSignatureDataUrl(teacherSig);
                          }
                        }}
                      >
                        จัดการลายเซ็น
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => void handleToggleStatus(teacher)}
                      >
                        {teacher.status === 'active' ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setResettingId(
                            resettingId === teacher.id ? null : teacher.id,
                          );
                          setResetPasswordValue('');
                        }}
                      >
                        รีเซ็ตรหัส
                      </button>
                    </div>
                    {resettingId === teacher.id && (
                      <div className="row-actions" style={{ marginTop: '0.5rem' }}>
                        <input
                          type="password"
                          aria-label="รหัสผ่านใหม่สำหรับครู"
                          placeholder="รหัสผ่านใหม่ (>= 6 ตัวอักษร)"
                          value={resetPasswordValue}
                          onChange={(e) => setResetPasswordValue(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => void handleResetPassword(teacher.id)}
                        >
                          บันทึกรหัสผ่าน
                        </button>
                      </div>
                    )}
                    {signingTeacherId === teacher.id && (
                      <div className="stack" style={{ marginTop: '0.75rem' }}>
                        <SignaturePadEditor
                          value={draftSignatureDataUrl}
                          onChange={setDraftSignatureDataUrl}
                          title={`ลายเซ็นของ ${teacher.fullName}`}
                          uploadLabel={`อัปโหลดรูปลายเซ็นของ ${teacher.fullName}`}
                        />
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() =>
                              void handleSaveTeacherSignature(teacher.id)
                            }
                          >
                            บันทึกลายเซ็น
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => setSigningTeacherId(null)}
                          >
                            ยกเลิก
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
