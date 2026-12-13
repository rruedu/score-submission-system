import {
  GRADING_PERIOD_ORDER,
  type AdminAssignmentRow,
  type AdminDashboardData,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type SubmissionStatus,
} from '@shared/index.js';
import {
  compareThaiNumeric,
  reconcileGradeRoomFilter,
} from './directoryFilter.js';

export interface AdminDashboardFilterState {
  gradeLevel: string;
  room: string;
  teacherName: string;
  periodKey: GradingPeriodKey | '';
  status: SubmissionStatus | '';
}

export interface AdminDashboardPeriodCell {
  periodKey: GradingPeriodKey;
  status: SubmissionStatus;
  enteredCount: number;
  totalActiveCount: number;
  isOverridden: boolean;
  canToggleOverride: boolean;
}

export interface AdminDashboardRowView {
  item: AdminAssignmentRow;
  periodCells: readonly AdminDashboardPeriodCell[];
}

export interface AdminDashboardKpiSummary {
  assignmentCount: number;
  totalSlots: number;
  submittedSlots: number;
  draftSlots: number;
  notStartedSlots: number;
  submittedPercent: number;
}

export interface AdminDashboardProjection {
  grades: string[];
  rooms: string[];
  teachers: string[];
  effectiveFilter: AdminDashboardFilterState;
  rows: AdminDashboardRowView[];
  kpi: AdminDashboardKpiSummary;
}

export function projectAdminDashboard(
  dashboard: AdminDashboardData | null,
  filter: AdminDashboardFilterState,
): AdminDashboardProjection {
  if (!dashboard) {
    return {
      grades: [],
      rooms: [],
      teachers: [],
      effectiveFilter: {
        gradeLevel: '',
        room: '',
        teacherName: '',
        periodKey: filter.periodKey,
        status: filter.status,
      },
      rows: [],
      kpi: {
        assignmentCount: 0,
        totalSlots: 0,
        submittedSlots: 0,
        draftSlots: 0,
        notStartedSlots: 0,
        submittedPercent: 0,
      },
    };
  }

  const gradeRoom = reconcileGradeRoomFilter(
    dashboard.items.map((entry) => entry.assignment),
    { gradeLevel: filter.gradeLevel, room: filter.room },
  );

  const teachers = [
    ...new Set(dashboard.items.map((entry) => entry.assignment.teacherName)),
  ].sort(compareThaiNumeric);
  const effectiveTeacher = teachers.includes(filter.teacherName)
    ? filter.teacherName
    : '';

  const effectiveFilter: AdminDashboardFilterState = {
    gradeLevel: gradeRoom.effectiveGrade,
    room: gradeRoom.effectiveRoom,
    teacherName: effectiveTeacher,
    periodKey: filter.periodKey,
    status: filter.status,
  };

  const globalStatusByPeriod = new Map<GradingPeriodKey, GradingPeriodStatus>();
  const visibleControlKeys: GradingPeriodKey[] = [];
  for (const control of dashboard.term.periodControls) {
    globalStatusByPeriod.set(control.periodKey, control.status);
    if (control.status !== 'hidden') {
      visibleControlKeys.push(control.periodKey);
    }
  }

  const filteredItems = dashboard.items.filter(({ assignment }) => {
    if (
      effectiveFilter.gradeLevel &&
      assignment.gradeLevel !== effectiveFilter.gradeLevel
    ) {
      return false;
    }
    if (effectiveFilter.room && assignment.room !== effectiveFilter.room) {
      return false;
    }
    if (
      effectiveFilter.teacherName &&
      assignment.teacherName !== effectiveFilter.teacherName
    ) {
      return false;
    }
    if (effectiveFilter.status) {
      if (effectiveFilter.periodKey) {
        if (
          assignment.submissionStatuses[effectiveFilter.periodKey] !==
          effectiveFilter.status
        ) {
          return false;
        }
      } else if (
        !GRADING_PERIOD_ORDER.some(
          (pk) => assignment.submissionStatuses[pk] === effectiveFilter.status,
        )
      ) {
        return false;
      }
    }
    return true;
  });

  const rows: AdminDashboardRowView[] = filteredItems.map((item) => {
    const { assignment, completionByPeriod } = item;
    const periodCells: AdminDashboardPeriodCell[] = GRADING_PERIOD_ORDER.map(
      (periodKey) => {
        const comp = completionByPeriod[periodKey];
        const globalStatus = globalStatusByPeriod.get(periodKey) ?? 'hidden';
        return {
          periodKey,
          status: assignment.submissionStatuses[periodKey],
          enteredCount: comp.enteredCount,
          totalActiveCount: comp.totalActiveCount,
          isOverridden: Boolean(assignment.overrideUnlocks[periodKey]),
          canToggleOverride:
            dashboard.term.isActive && globalStatus === 'locked',
        };
      },
    );
    return { item, periodCells };
  });

  const targetPeriods: readonly GradingPeriodKey[] = effectiveFilter.periodKey
    ? [effectiveFilter.periodKey]
    : visibleControlKeys.length > 0
      ? visibleControlKeys
      : GRADING_PERIOD_ORDER;

  let totalSlots = 0;
  let submittedSlots = 0;
  let draftSlots = 0;
  let notStartedSlots = 0;

  for (const { assignment } of filteredItems) {
    for (const pk of targetPeriods) {
      totalSlots += 1;
      const st = assignment.submissionStatuses[pk];
      if (st === 'submitted') {
        submittedSlots += 1;
      } else if (st === 'draft') {
        draftSlots += 1;
      } else {
        notStartedSlots += 1;
      }
    }
  }

  const submittedPercent =
    totalSlots > 0 ? Math.round((submittedSlots / totalSlots) * 100) : 0;

  return {
    grades: gradeRoom.grades,
    rooms: gradeRoom.rooms,
    teachers,
    effectiveFilter,
    rows,
    kpi: {
      assignmentCount: filteredItems.length,
      totalSlots,
      submittedSlots,
      draftSlots,
      notStartedSlots,
      submittedPercent,
    },
  };
}
