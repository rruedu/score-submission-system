import { createAdminDashboardService } from './adminDashboardService.js';
import { createAssignmentScoreService } from './assignmentScoreService.js';
import { createAuthService } from './authService.js';
import type { ServiceContext } from './context.js';
import {
  createInMemoryCacheStore,
  createInMemorySecretStore,
  type CacheStore,
  type Clock,
  type CryptoProvider,
  type SecretStore,
} from './ports.js';
import { createRoomReportService } from './roomReportService.js';
import { createSchoolProfileService } from './schoolProfileService.js';
import { createSignatureService } from './signatureService.js';
import type { SheetStore } from './sheetStore.js';
import { createStudentAuthService } from './studentAuthService.js';
import { createStudentPortalInvalidatingSheetStore } from './studentPortalCache.js';
import { createStudentPortalService } from './studentPortalService.js';
import { createStudentRosterService } from './studentRosterService.js';
import { createTeacherAccountService } from './teacherAccountService.js';
import { createTermPeriodService } from './termPeriodService.js';

export type { SetupWorkbookInput, SetupWorkbookResult } from './authService.js';

export interface BackendOptions {
  cache?: CacheStore;
  secrets?: SecretStore;
}

export function createBackend(
  store: SheetStore,
  crypto: CryptoProvider,
  clock: Clock,
  options: BackendOptions = {},
) {
  const cache = options.cache ?? createInMemoryCacheStore(clock);
  const secrets = options.secrets ?? createInMemorySecretStore();
  const ctx: ServiceContext = {
    store: createStudentPortalInvalidatingSheetStore(store, cache),
    crypto,
    clock,
    cache,
    secrets,
  };
  return {
    ...createAuthService(ctx),
    ...createStudentAuthService(ctx),
    ...createStudentPortalService(ctx),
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
