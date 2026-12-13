interface StudentDirectoryFilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  gradeValue: string;
  grades: readonly string[];
  onGradeChange: (value: string) => void;
  roomValue: string;
  rooms: readonly string[];
  onRoomChange: (value: string) => void;
}

export function StudentDirectoryFilterBar({
  search,
  onSearchChange,
  gradeValue,
  grades,
  onGradeChange,
  roomValue,
  rooms,
  onRoomChange,
}: StudentDirectoryFilterBarProps) {
  return (
    <div className="row-actions" style={{ flexWrap: 'wrap' }}>
      <label className="field" style={{ minWidth: '200px' }}>
        <span>ค้นหานักเรียน</span>
        <input
          type="search"
          placeholder="พิมพ์รหัส หรือ ชื่อ-นามสกุล..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </label>
      <label className="field">
        <span>กรองระดับชั้น</span>
        <select
          value={gradeValue}
          onChange={(e) => {
            onGradeChange(e.target.value);
            onRoomChange('');
          }}
        >
          <option value="">ทุกชั้น</option>
          {grades.map((grade) => (
            <option key={grade} value={grade}>
              {grade}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>กรองห้อง</span>
        <select value={roomValue} onChange={(e) => onRoomChange(e.target.value)}>
          <option value="">ทุกห้อง</option>
          {rooms.map((room) => (
            <option key={room} value={room}>
              {room}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
