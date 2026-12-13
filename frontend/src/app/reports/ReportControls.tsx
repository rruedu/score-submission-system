import type { CSSProperties } from 'react';
import {
  GRADING_PERIOD_LABELS,
  type GradingPeriodKey,
  type TeacherSignatureEntry,
} from '@shared/index.js';

interface PeriodFilterBarProps {
  visiblePeriodKeys: readonly GradingPeriodKey[];
  selectedPeriodKeys: readonly GradingPeriodKey[];
  onTogglePeriod: (periodKey: GradingPeriodKey) => void;
  style?: CSSProperties;
}

export function PeriodFilterBar({
  visiblePeriodKeys,
  selectedPeriodKeys,
  onTogglePeriod,
  style,
}: PeriodFilterBarProps) {
  return (
    <div className="row-actions" style={{ flexWrap: 'wrap', ...style }}>
      <span>เลือกช่วงคะแนนที่แสดง:</span>
      {visiblePeriodKeys.map((pk) => (
        <label key={pk} className="checkbox-field">
          <input
            type="checkbox"
            checked={selectedPeriodKeys.includes(pk)}
            onChange={() => onTogglePeriod(pk)}
          />
          <span>{GRADING_PERIOD_LABELS[pk]}</span>
        </label>
      ))}
    </div>
  );
}

interface AdvisorPickerFieldProps {
  slotLabel: string;
  teacherId: string;
  manualName: string;
  hasMissingSignatureWarning: boolean;
  activeTeachers: readonly TeacherSignatureEntry[];
  disabled?: boolean;
  onTeacherIdChange: (teacherId: string) => void;
  onManualNameChange: (name: string) => void;
}

export function AdvisorPickerField({
  slotLabel,
  teacherId,
  manualName,
  hasMissingSignatureWarning,
  activeTeachers,
  disabled = false,
  onTeacherIdChange,
  onManualNameChange,
}: AdvisorPickerFieldProps) {
  return (
    <div className="stack" style={{ gap: '0.4rem' }}>
      <label className="field">
        <span>เลือกครูที่ปรึกษา ({slotLabel})</span>
        <select
          value={teacherId}
          disabled={disabled}
          onChange={(e) => onTeacherIdChange(e.target.value)}
        >
          <option value="">-- พิมพ์ชื่อเอง / เว้นว่าง --</option>
          {activeTeachers.map((t) => (
            <option key={t.teacherId} value={t.teacherId}>
              {t.fullName}
              {t.signatureDataUrl ? ' (มีลายเซ็น)' : ''}
            </option>
          ))}
        </select>
      </label>
      {teacherId ? (
        hasMissingSignatureWarning && (
          <p className="subtitle" style={{ margin: 0, fontSize: '0.84rem' }}>
            ครูท่านนี้ยังไม่ได้ตั้งค่าลายเซ็นอิเล็กทรอนิกส์ (ระบบจะเว้นว่างไว้เซ็นมือ)
          </p>
        )
      ) : (
        <label className="field">
          <span>ชื่อครูที่ปรึกษา ({slotLabel})</span>
          <input
            type="text"
            placeholder="เว้นว่างได้หากต้องการเขียนมือ"
            value={manualName}
            disabled={disabled}
            onChange={(e) => onManualNameChange(e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
