import { useMemo, useState } from 'react';
import type { ApiClient } from '@shared/index.js';
import {
  LoadingCard,
  RefreshButton,
  RefreshingPill,
} from '../LoadingFeedback.js';
import { useCachedQuery } from '../useCachedQuery.js';

interface AuditLogsPanelProps {
  api: ApiClient;
  token: string;
}

export function AuditLogsPanel({ api, token }: AuditLogsPanelProps) {
  const auditLogsQuery = useCachedQuery(
    api,
    'listAuditLogs',
    [{ token, limit: 200 }],
    {
      loadingTitle: 'กำลังโหลดประวัติการใช้งาน...',
      refreshTitle: 'กำลังรีเฟรชประวัติการใช้งาน...',
      refreshSuccessToast: 'อัปเดตประวัติการใช้งานล่าสุดแล้ว',
      errorFallback: 'โหลดประวัติการใช้งานไม่สำเร็จ',
    },
  );
  const auditLogs = auditLogsQuery.data ?? [];
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditSearch, setAuditSearch] = useState('');

  const distinctAuditActions = useMemo(
    () => [...new Set(auditLogs.map((l) => l.actionType))].sort(),
    [auditLogs],
  );

  const filteredAuditLogs = useMemo(() => {
    const query = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditActionFilter && log.actionType !== auditActionFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        log.actorName.toLowerCase().includes(query) ||
        log.actionType.toLowerCase().includes(query) ||
        log.summaryJson.toLowerCase().includes(query) ||
        log.targetEntityId.toLowerCase().includes(query)
      );
    });
  }, [auditLogs, auditActionFilter, auditSearch]);

  return (
    <section className="card">
      <div className="row-between" style={{ marginBottom: '0.75rem' }}>
        <div className="row-actions" style={{ alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>
            ประวัติการใช้งานระบบล่าสุด ({filteredAuditLogs.length})
          </h3>
          <RefreshingPill visible={auditLogsQuery.refreshing} />
        </div>
        <div className="row-actions" style={{ alignItems: 'flex-end' }}>
          <label className="field">
            <span>ประเภทกิจกรรม</span>
            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
            >
              <option value="">ทุกกิจกรรม</option>
              {distinctAuditActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ minWidth: '200px' }}>
            <span>ค้นหาประวัติ</span>
            <input
              type="search"
              placeholder="ชื่อผู้ดำเนินการ หรือรายละเอียด..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
            />
          </label>
          <RefreshButton
            onClick={() => void auditLogsQuery.reload({ manual: true })}
            disabled={auditLogsQuery.loading || auditLogsQuery.refreshing}
          />
        </div>
      </div>

      {auditLogsQuery.error && (
        <div className="alert alert-error" role="alert">
          {auditLogsQuery.error}
        </div>
      )}

      {auditLogsQuery.loading && auditLogs.length === 0 ? (
        <LoadingCard message="กำลังโหลดประวัติการใช้งาน..." />
      ) : filteredAuditLogs.length === 0 ? (
        <p className="subtitle">ยังไม่มีประวัติการใช้งานที่ตรงกับเงื่อนไข</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>วันเวลา</th>
                <th>ผู้ดำเนินการ</th>
                <th>กิจกรรม</th>
                <th>รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {filteredAuditLogs.map((log) => (
                <tr key={log.id}>
                  <td>
                    {log.createdAt
                      ? new Date(log.createdAt).toLocaleString('th-TH')
                      : '-'}
                  </td>
                  <td>{log.actorName || '-'}</td>
                  <td>
                    <code>{log.actionType}</code>
                  </td>
                  <td style={{ wordBreak: 'break-word' }}>
                    {log.summaryJson}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
