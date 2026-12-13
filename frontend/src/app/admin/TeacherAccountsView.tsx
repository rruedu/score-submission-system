import { useMemo, useState, type FormEvent } from 'react';
import type {
  AccountStatus,
  ApiClient,
  TeacherAccountSummary,
} from '@shared/index.js';
import {
  validateTeacherImportRows,
  type ParsedTeacherPreviewRow,
} from '../../utils/importTemplates.js';
import { runWithPopup } from '../../utils/popup.js';
import { RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { SignaturePadEditor } from '../SignaturePadEditor.js';
import { useCachedQuery } from '../useCachedQuery.js';
import { BulkImportCard } from './BulkImportCard.js';

interface TeacherAccountsViewProps {
  api: ApiClient;
  token: string;
}

export function TeacherAccountsView({ api, token }: TeacherAccountsViewProps) {
  const teachersQuery = useCachedQuery(api, 'listTeachers', [token], {
    loadingTitle: 'กำลังโหลดข้อมูลครู...',
    refreshTitle: 'กำลังรีเฟรชข้อมูลครู...',
    refreshSuccessToast: 'อัปเดตข้อมูลครูล่าสุดแล้ว',
    errorFallback: 'โหลดรายชื่อครูไม่สำเร็จ',
  });
  const signaturesQuery = useCachedQuery(api, 'getSignatureDirectory', [token], {
    silent: true,
    errorFallback: 'โหลดลายเซ็นครูไม่สำเร็จ',
  });

  const teachers = teachersQuery.data ?? [];
  const signaturesByTeacherId = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const item of signaturesQuery.data?.teachers ?? []) {
      map[item.teacherId] = item.signatureDataUrl;
    }
    return map;
  }, [signaturesQuery.data]);
  const loading = teachersQuery.loading;
  const refreshing = teachersQuery.refreshing;
  const [actionError, setErrorMessage] = useState<string | null>(null);
  const errorMessage = actionError ?? teachersQuery.error;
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
  const [teacherSearch, setTeacherSearch] = useState('');

  const filteredTeachers = useMemo(() => {
    const query = teacherSearch.trim().toLowerCase();
    if (!query) {
      return teachers;
    }
    return teachers.filter(
      (t) =>
        t.username.toLowerCase().includes(query) ||
        t.fullName.toLowerCase().includes(query),
    );
  }, [teachers, teacherSearch]);

  const loadTeachers = async (options?: { manual?: boolean }) => {
    setErrorMessage(null);
    await Promise.all([
      teachersQuery.reload(options),
      signaturesQuery.reload(),
    ]);
  };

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
      signaturesQuery.setData((prev) =>
        prev
          ? {
              ...prev,
              teachers: prev.teachers.map((t) =>
                t.teacherId === teacherId
                  ? { ...t, signatureDataUrl: updated.signatureDataUrl }
                  : t,
              ),
            }
          : prev,
      );
      setSigningTeacherId(null);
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

      <BulkImportCard<ParsedTeacherPreviewRow>
        title="นำเข้าบัญชีครูแบบไฟล์ (.xlsx / .csv)"
        supportedColumns={['username', 'fullName', 'password']}
        templateKind="teachers"
        fileInputLabel="นำเข้าไฟล์บัญชีครู (.xlsx / .csv)"
        readErrorFallback="ไม่สามารถอ่านไฟล์ได้"
        previewColumns={[
          { header: 'ชื่อผู้ใช้', render: (row) => row.username },
          { header: 'ชื่อ-นามสกุล', render: (row) => row.fullName },
        ]}
        resultColumnLabel="ผลการตรวจสอบ"
        confirmLabel="ยืนยันนำเข้าบัญชีครู"
        loadingTitle="กำลังนำเข้าบัญชีครู..."
        commitErrorFallback="นำเข้าบัญชีครูไม่สำเร็จ"
        formatSuccessMessage={(count) => `นำเข้าบัญชีครูสำเร็จ ${count} บัญชี`}
        parseRows={(rows) =>
          validateTeacherImportRows(
            rows,
            new Set(teachers.map((t) => t.username)),
          )
        }
        onCommit={(validRows) =>
          api.bulkImportTeachers({
            token,
            rows: validRows.map((row) => ({
              username: row.username,
              fullName: row.fullName,
              password: row.password,
              status: row.status,
            })),
          })
        }
        onError={setErrorMessage}
        onStatus={setStatusMessage}
        onImported={() => loadTeachers()}
      />

      <section className="card">
        <div className="row-between" style={{ marginBottom: '0.75rem' }}>
          <h3 style={{ margin: 0 }}>
            รายชื่อบัญชีครูทั้งหมด ({filteredTeachers.length}
            {teacherSearch.trim() ? ` / ${teachers.length}` : ''})
          </h3>
          <label className="field" style={{ minWidth: '220px' }}>
            <span>ค้นหาครู</span>
            <input
              type="search"
              placeholder="พิมพ์ชื่อผู้ใช้ หรือ ชื่อ-นามสกุล..."
              value={teacherSearch}
              onChange={(e) => setTeacherSearch(e.target.value)}
            />
          </label>
        </div>
        {loading ? (
          <p>กำลังโหลดข้อมูล...</p>
        ) : filteredTeachers.length === 0 ? (
          <p className="subtitle">
            {teachers.length === 0
              ? 'ยังไม่มีบัญชีครูในระบบ'
              : 'ไม่พบบัญชีครูที่ตรงกับคำค้นหา'}
          </p>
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
              {filteredTeachers.map((teacher) => {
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
