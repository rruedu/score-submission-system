import {
  GRADING_PERIOD_ORDER,
  normalizeSubjectCode,
  type GradingPeriodKey,
  type MaxScoresByPeriod,
  type RoomOption,
  type RoomTarget,
  type TeachingAssignmentSummary,
} from '@shared/index.js';
import { compareThaiNumeric } from './directoryFilter.js';
import { formatRoomKey, parseRoomKey } from './scoreSummary.js';

export const DEFAULT_MAX_SCORES: MaxScoresByPeriod = {
  pre_midterm: 25,
  midterm: 20,
  post_midterm: 25,
  final: 30,
};

export interface MaxScoreSumResult {
  total: number;
  isValid: boolean;
}

export interface RoomChipState {
  key: string;
  room: RoomOption;
  isDuplicate: boolean;
  isChecked: boolean;
}

export interface GradeRoomPickerGroup {
  gradeLevel: string;
  selectableKeys: string[];
  allSelected: boolean;
  chips: RoomChipState[];
}

export interface RoomPickerProjection {
  duplicateRoomKeys: ReadonlySet<string>;
  effectiveSelectedRoomKeys: string[];
  groups: GradeRoomPickerGroup[];
}

export interface SubjectAssignmentGroup {
  groupKey: string;
  subjectCode: string;
  subjectName: string;
  items: TeachingAssignmentSummary[];
}

export function sumMaxScores(maxScores: MaxScoresByPeriod): MaxScoreSumResult {
  let total = 0;
  let allNonNegative = true;
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const value = Number(maxScores[periodKey]);
    if (!Number.isFinite(value) || value < 0) {
      allNonNegative = false;
      continue;
    }
    total += value;
  }
  const rounded = Math.round(total * 100) / 100;
  return {
    total: rounded,
    isValid: allNonNegative && Math.abs(total - 100) <= 1e-6,
  };
}

export function pruneValidRoomKeys(
  selectedRoomKeys: readonly string[],
  rooms: readonly RoomOption[],
): string[] {
  const validKeys = new Set(
    rooms.map((r) => formatRoomKey(r.gradeLevel, r.room)),
  );
  return selectedRoomKeys.filter((key) => validKeys.has(key));
}

export function projectRoomPicker(params: {
  rooms: readonly RoomOption[];
  assignments: readonly TeachingAssignmentSummary[];
  draftSubjectCode: string;
  selectedRoomKeys: readonly string[];
}): RoomPickerProjection {
  const normalizedDraftCode = normalizeSubjectCode(params.draftSubjectCode);
  const duplicateRoomKeys = new Set<string>();
  if (normalizedDraftCode) {
    for (const item of params.assignments) {
      if (normalizeSubjectCode(item.subjectCode) === normalizedDraftCode) {
        duplicateRoomKeys.add(formatRoomKey(item.gradeLevel, item.room));
      }
    }
  }

  const effectiveSelectedRoomKeys = params.selectedRoomKeys.filter(
    (key) => !duplicateRoomKeys.has(key),
  );
  const selectedSet = new Set(effectiveSelectedRoomKeys);

  const byGrade = new Map<string, RoomOption[]>();
  for (const room of params.rooms) {
    const list = byGrade.get(room.gradeLevel) ?? [];
    list.push(room);
    byGrade.set(room.gradeLevel, list);
  }

  const groups: GradeRoomPickerGroup[] = [...byGrade.entries()]
    .sort(([a], [b]) => compareThaiNumeric(a, b))
    .map(([gradeLevel, gradeRooms]) => {
      const sortedRooms = [...gradeRooms].sort((a, b) =>
        compareThaiNumeric(a.room, b.room),
      );
      const selectableKeys: string[] = [];
      const chips: RoomChipState[] = sortedRooms.map((room) => {
        const key = formatRoomKey(room.gradeLevel, room.room);
        const isDuplicate = duplicateRoomKeys.has(key);
        if (!isDuplicate) {
          selectableKeys.push(key);
        }
        return {
          key,
          room,
          isDuplicate,
          isChecked: !isDuplicate && selectedSet.has(key),
        };
      });
      const allSelected =
        selectableKeys.length > 0 &&
        selectableKeys.every((key) => selectedSet.has(key));
      return {
        gradeLevel,
        selectableKeys,
        allSelected,
        chips,
      };
    });

  return {
    duplicateRoomKeys,
    effectiveSelectedRoomKeys,
    groups,
  };
}

export function toggleRoomSelection(
  selectedRoomKeys: readonly string[],
  roomKey: string,
  duplicateRoomKeys: ReadonlySet<string>,
): string[] {
  if (duplicateRoomKeys.has(roomKey)) {
    return [...selectedRoomKeys];
  }
  return selectedRoomKeys.includes(roomKey)
    ? selectedRoomKeys.filter((key) => key !== roomKey)
    : [...selectedRoomKeys, roomKey];
}

export function toggleGradeRoomSelection(
  selectedRoomKeys: readonly string[],
  selectableKeys: readonly string[],
): string[] {
  if (selectableKeys.length === 0) {
    return [...selectedRoomKeys];
  }
  const selectedSet = new Set(selectedRoomKeys);
  const allSelected = selectableKeys.every((key) => selectedSet.has(key));
  if (allSelected) {
    const toRemove = new Set(selectableKeys);
    return selectedRoomKeys.filter((key) => !toRemove.has(key));
  }
  const next = [...selectedRoomKeys];
  for (const key of selectableKeys) {
    if (!selectedSet.has(key)) {
      next.push(key);
    }
  }
  return next;
}

export function resolveSelectedRoomTargets(
  effectiveSelectedRoomKeys: readonly string[],
): RoomTarget[] {
  const targets: RoomTarget[] = [];
  for (const key of effectiveSelectedRoomKeys) {
    const parsed = parseRoomKey(key);
    if (parsed) {
      targets.push(parsed);
    }
  }
  return targets;
}

export function groupAndSortAssignments(
  assignments: readonly TeachingAssignmentSummary[],
): SubjectAssignmentGroup[] {
  const map = new Map<string, SubjectAssignmentGroup>();
  for (const item of assignments) {
    const groupKey = `${normalizeSubjectCode(item.subjectCode)}::${item.subjectName.trim()}`;
    const existing = map.get(groupKey);
    if (existing) {
      existing.items.push(item);
    } else {
      map.set(groupKey, {
        groupKey,
        subjectCode: item.subjectCode,
        subjectName: item.subjectName,
        items: [item],
      });
    }
  }

  const groups = [...map.values()].sort(
    (a, b) =>
      compareThaiNumeric(a.subjectCode, b.subjectCode) ||
      a.subjectName.localeCompare(b.subjectName, 'th'),
  );
  for (const group of groups) {
    group.items.sort(
      (a, b) =>
        compareThaiNumeric(a.gradeLevel, b.gradeLevel) ||
        compareThaiNumeric(a.room, b.room),
    );
  }
  return groups;
}

export function isPeriodLockedOnAssignment(
  item: TeachingAssignmentSummary,
  periodKey: GradingPeriodKey,
): boolean {
  return (
    item.visiblePeriods.find((period) => period.periodKey === periodKey)
      ?.status === 'locked'
  );
}
