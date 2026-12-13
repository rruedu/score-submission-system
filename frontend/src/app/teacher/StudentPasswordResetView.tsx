import { useMemo, useState } from 'react';
import type { ApiClient, StudentAccountOverview } from '@shared/index.js';
import { filterStudentDirectory } from '../../utils/directoryFilter.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
import { StudentDirectoryFilterBar } from '../StudentDirectoryFilterBar.js';
import {
  confirmAndResetStudentPassword,
  StudentPasswordStatusBadge,
} from '../studentPasswordReset.js';
import { useCachedQuery } from '../useCachedQuery.js';

interface StudentPasswordResetViewProps {
  api: ApiClient;
  token: string;
}

export function StudentPasswordResetView({
  api,
  token,
}: StudentPasswordResetViewProps) {
  const accountsQuery = useCachedQuery(api, 'listStudentAccounts', [token], {
    loadingTitle: 'กำลังโหลดข้อมูลบัญชีนักเรียน...',
    refreshTitle: 'กำลังรีเฟรชข้อมูลบัญชีนักเรียน...',
    refreshSuccessToast: 'อัปเดตข้อมูลบัญชีนักเรียนล่าสุดแล้ว',
    errorFallback: 'โหลดข้อมูลบัญชีนักเรียนไม่สำเร็จ',
  });

  const [gradeFilter, setGradeFilter] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const accountList = accountsQuery.data;
  const allItems = accountList?.items ?? [];
  const errorMessage = actionError ?? accountsQuery.error;

  const directory = useMemo(
    () =>
      filterStudentDirectory(allItems, {
        gradeLevel: gradeFilter,
        room: roomFilter,
        search: searchQuery,
      }),
    [allItems, gradeFilter, roomFilter, searchQuery],
  );
  const filteredItems = directory.items;

  const handleReset = async (item: StudentAccountOverview) => {
    setActionError(null);
    setStatusMessage(null);
    const didReset = await confirmAndResetStudentPassword({
      api,
      token,
      studentCode: item.studentCode,
      fullName: item.fullName,
      onError: setActionError,
      onSuccess: setStatusMessage,
    });
    if (didReset) {
      await accountsQuery.reload();
    }
  };

  if (accountsQuery.loading && !accountList) {
    return <LoadingCard message="กำลังโหลดข้อมูลบัญชีนักเรียน..." />;
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>รีเซ็ตรหัสผ่านนักเรียน</h2>
            {accountList?.termDisplayLabel && (
              <span className="badge badge-success">
                ภาคเรียน {accountList.termDisplayLabel}
              </span>
            )}
            <RefreshingPill visible={accountsQuery.refreshing} />
          </div>
          <RefreshButton
            onClick={() => void accountsQuery.reload({ manual: true })}
            disabled={accountsQuery.loading || accountsQuery.refreshing}
          />
        </div>
        <p className="subtitle" style={{ marginTop: '0.4rem', marginBottom: 0 }}>
          ครูสามารถค้นหานักเรียนได้ทุกห้องเพื่อตรวจสอบสถานะรหัสผ่านและรีเซ็ตกลับเป็นรหัสนักเรียนได้ทันที
        </p>

        {errorMessage && (
          <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {errorMessage}
          </div>
        )}
        {statusMessage && (
          <div className="alert alert-success" role="status" style={{ marginTop: '0.75rem' }}>
            {statusMessage}
          </div>
        )}
      </section>

      <section className="card">
        <div className="row-between" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
          <h3>
            บัญชีนักเรียน ({filteredItems.length}
            {directory.hasActiveFilter ? ` / ${allItems.length}` : ''})
          </h3>
          <StudentDirectoryFilterBar
            search={searchQuery}
            onSearchChange={setSearchQuery}
            gradeValue={directory.effectiveGrade}
            grades={directory.grades}
            onGradeChange={setGradeFilter}
            roomValue={directory.effectiveRoom}
            rooms={directory.rooms}
            onRoomChange={setRoomFilter}
          />
        </div>

        {!accountList?.termId ? (
          <p className="subtitle">ยังไม่มีภาคเรียนปัจจุบันที่เปิดใช้งาน</p>
        ) : filteredItems.length === 0 ? (
          <p className="subtitle">ไม่พบข้อมูลนักเรียนตามเงื่อนไขที่เลือก</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>รหัสนักเรียน</th>
                  <th>ชื่อ-นามสกุล</th>
                  <th>ชั้น/ห้อง</th>
                  <th>เลขที่</th>
                  <th>สถานะรหัสผ่าน</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.studentId}>
                    <td>{item.studentCode}</td>
                    <td>{item.fullName}</td>
                    <td>
                      {item.gradeLevel}/{item.room}
                    </td>
                    <td>{item.seatNumber}</td>
                    <td>
                      <StudentPasswordStatusBadge status={item.passwordStatus} />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-secondary"
                        aria-label={`รีเซ็ตรหัสผ่าน ${item.studentCode} ${item.fullName}`}
                        onClick={() => void handleReset(item)}
                      >
                        รีเซ็ตรหัสผ่าน
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
