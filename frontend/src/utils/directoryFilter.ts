export interface GradeRoomRecord {
  gradeLevel: string;
  room: string;
}

export interface GradeRoomFilterState {
  gradeLevel: string;
  room: string;
}

export interface ReconciledGradeRoomFilter {
  grades: string[];
  rooms: string[];
  effectiveGrade: string;
  effectiveRoom: string;
}

export interface StudentDirectoryRecord extends GradeRoomRecord {
  studentCode: string;
  fullName: string;
}

export interface StudentDirectoryFilterState extends GradeRoomFilterState {
  search: string;
}

export interface FilteredStudentDirectory<T extends StudentDirectoryRecord>
  extends ReconciledGradeRoomFilter {
  items: T[];
  hasActiveFilter: boolean;
}

export function compareThaiNumeric(a: string, b: string): number {
  return a.localeCompare(b, 'th', { numeric: true });
}

export function reconcileGradeRoomFilter<T extends GradeRoomRecord>(
  items: readonly T[],
  filter: GradeRoomFilterState,
): ReconciledGradeRoomFilter {
  const grades = [...new Set(items.map((item) => item.gradeLevel))].sort(
    compareThaiNumeric,
  );
  const effectiveGrade = grades.includes(filter.gradeLevel)
    ? filter.gradeLevel
    : '';

  const scopedForRooms = effectiveGrade
    ? items.filter((item) => item.gradeLevel === effectiveGrade)
    : items;
  const rooms = [...new Set(scopedForRooms.map((item) => item.room))].sort(
    compareThaiNumeric,
  );
  const effectiveRoom = rooms.includes(filter.room) ? filter.room : '';

  return {
    grades,
    rooms,
    effectiveGrade,
    effectiveRoom,
  };
}

export function filterStudentDirectory<T extends StudentDirectoryRecord>(
  items: readonly T[],
  filter: StudentDirectoryFilterState,
): FilteredStudentDirectory<T> {
  const reconciled = reconcileGradeRoomFilter(items, filter);
  const query = filter.search.trim().toLowerCase();

  const filtered = items.filter(
    (item) =>
      (!reconciled.effectiveGrade ||
        item.gradeLevel === reconciled.effectiveGrade) &&
      (!reconciled.effectiveRoom || item.room === reconciled.effectiveRoom) &&
      (!query ||
        item.studentCode.toLowerCase().includes(query) ||
        item.fullName.toLowerCase().includes(query)),
  );

  return {
    ...reconciled,
    items: filtered,
    hasActiveFilter: Boolean(
      query || reconciled.effectiveGrade || reconciled.effectiveRoom,
    ),
  };
}
