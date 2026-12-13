import type { AssignmentStudentScope } from '@shared/index.js';

export interface SelectableStudentItem {
  studentId: string;
  studentCode: string;
  fullName: string;
  seatNumber: number;
  hasAnyScore?: boolean;
}

interface AssignmentStudentPickerProps {
  scope: AssignmentStudentScope;
  onScopeChange: (scope: AssignmentStudentScope) => void;
  students: readonly SelectableStudentItem[];
  loading?: boolean;
  selectedStudentIds: readonly string[];
  onToggleStudent: (studentId: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
  roomLabel: string;
  radioGroupName: string;
}

export function AssignmentStudentPicker({
  scope,
  onScopeChange,
  students,
  loading = false,
  selectedStudentIds,
  onToggleStudent,
  onSelectAll,
  onClearAll,
  roomLabel,
  radioGroupName,
}: AssignmentStudentPickerProps) {
  const selectedSet = new Set(selectedStudentIds);

  return (
    <div className="student-picker-box stack" style={{ gap: '0.6rem' }}>
      <div className="row-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <strong>นักเรียนที่เรียนในห้อง {roomLabel}</strong>
        <div className="row-actions" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
          <label className="student-scope-option">
            <input
              type="radio"
              name={radioGroupName}
              checked={scope === 'whole_room'}
              onChange={() => onScopeChange('whole_room')}
            />
            <span>เรียนทั้งห้อง (ค่าเริ่มต้น · ซิงก์อัตโนมัติ)</span>
          </label>
          <label className="student-scope-option">
            <input
              type="radio"
              name={radioGroupName}
              checked={scope === 'selected_students'}
              onChange={() => onScopeChange('selected_students')}
            />
            <span>เลือกนักเรียนเฉพาะกลุ่ม</span>
          </label>
        </div>
      </div>

      {scope === 'selected_students' && (
        <div className="stack" style={{ gap: '0.5rem' }}>
          <div className="row-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="subtitle" style={{ margin: 0 }}>
              เลือกแล้ว <strong>{selectedStudentIds.length}</strong> /{' '}
              {students.length} คน (นักเรียนที่ย้ายเข้าห้องทีหลังจะไม่ถูกเพิ่มอัตโนมัติ)
            </span>
            <div className="row-actions">
              <button
                type="button"
                className="btn-secondary btn-compact"
                disabled={loading || students.length === 0}
                onClick={onSelectAll}
              >
                เลือกทั้งหมด
              </button>
              <button
                type="button"
                className="btn-secondary btn-compact"
                disabled={loading || selectedStudentIds.length === 0}
                onClick={onClearAll}
              >
                ล้างทั้งหมด
              </button>
            </div>
          </div>

          {loading ? (
            <p className="subtitle" style={{ margin: 0 }}>
              กำลังโหลดรายชื่อนักเรียนในห้อง...
            </p>
          ) : students.length === 0 ? (
            <p className="subtitle" style={{ margin: 0 }}>
              ยังไม่มีนักเรียนที่กำลังเรียนในห้องนี้
            </p>
          ) : (
            <div className="student-picker-grid">
              {students.map((student) => {
                const isChecked = selectedSet.has(student.studentId);
                return (
                  <label
                    key={student.studentId}
                    className={
                      isChecked
                        ? 'student-picker-item student-picker-item-selected'
                        : 'student-picker-item'
                    }
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleStudent(student.studentId)}
                    />
                    <span className="student-picker-text">
                      เลขที่ {student.seatNumber} · {student.studentCode}{' '}
                      {student.fullName}
                    </span>
                    {student.hasAnyScore && (
                      <span className="badge badge-muted">มีคะแนนแล้ว</span>
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
