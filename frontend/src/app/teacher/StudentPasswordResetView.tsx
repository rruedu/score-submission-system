import { useMemo, useState } from 'react';
import type { ApiClient, StudentAccountOverview } from '@shared/index.js';
import { LoadingCard, RefreshButton, RefreshingPill } from '../LoadingFeedback.js';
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

  const distinctGrades = useMemo(
    () => [...new Set(allItems.map((item) => item.gradeLevel))].sort(),
    [allItems],
  );

  const distinctRooms = useMemo(() => {
    const scoped = gradeFilter
      ? allItems.filter((item) => item.gradeLevel === gradeFilter)
      : allItems;
    return [...new Set(scoped.map((item) => item.room))].sort((a, b) =>
      a.localeCompare(b, 'th', { numeric: true }),
    );
  }, [allItems, gradeFilter]);

  const effectiveRoomFilter = distinctRooms.includes(roomFilter)
    ? roomFilter
    : '';

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allItems.filter(
      (item) =>
        (!gradeFilter || item.gradeLevel === gradeFilter) &&
        (!effectiveRoomFilter || item.room === effectiveRoomFilter) &&
        (!query ||
          item.studentCode.toLowerCase().includes(query) ||
          item.fullName.toLowerCase().includes(query)),
    );
  }, [allItems, gradeFilter, effectiveRoomFilter, searchQuery]);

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
            {searchQuery.trim() || gradeFilter || effectiveRoomFilter
              ? ` / ${allItems.length}`
              : ''}
            )
          </h3>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <label className="field" style={{ minWidth: '200px' }}>
              <span>ค้นหานักเรียน</span>
              <input
                type="search"
                placeholder="พิมพ์รหัส หรือ ชื่อ-นามสกุล..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
            <label className="field">
              <span>กรองระดับชั้น</span>
              <select
                value={gradeFilter}
                onChange={(e) => {
                  setGradeFilter(e.target.value);
                  setRoomFilter('');
                }}
              >
                <option value="">ทุกชั้น</option>
                {distinctGrades.map((grade) => (
                  <option key={grade} value={grade}>
                    {grade}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>กรองห้อง</span>
              <select
                value={effectiveRoomFilter}
                onChange={(e) => setRoomFilter(e.target.value)}
              >
                <option value="">ทุกห้อง</option>
                {distinctRooms.map((room) => (
                  <option key={room} value={room}>
                    {room}
                  </option>
                ))}
              </select>
            </label>
          </div>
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
