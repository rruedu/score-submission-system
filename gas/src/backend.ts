import { createAdminDashboardService } from './adminDashboardService.js';
import { createAssignmentScoreService } from './assignmentScoreService.js';
import { createAuthService } from './authService.js';
import type { ServiceContext } from './context.js';
import type { Clock, CryptoProvider } from './ports.js';
import { createRoomReportService } from './roomReportService.js';
import { createSchoolProfileService } from './schoolProfileService.js';
import { createSignatureService } from './signatureService.js';
import type { SheetStore } from './sheetStore.js';
import { createStudentRosterService } from './studentRosterService.js';
import { createTeacherAccountService } from './teacherAccountService.js';
import { createTermPeriodService } from './termPeriodService.js';

export type { SetupWorkbookInput, SetupWorkbookResult } from './authService.js';

export function createBackend(
  store: SheetStore,
  crypto: CryptoProvider,
  clock: Clock,
) {
  const ctx: ServiceContext = { store, crypto, clock };
  return {
    ...createAuthService(ctx),
    ...createTeacherAccountService(ctx),
    ...createTermPeriodService(ctx),
    ...createStudentRosterService(ctx),
    ...createAssignmentScoreService(ctx),
    ...createAdminDashboardService(ctx),
    ...createRoomReportService(ctx),
    ...createSchoolProfileService(ctx),
    ...createSignatureService(ctx),
  };
}

export type Backend = ReturnType<typeof createBackend>;
