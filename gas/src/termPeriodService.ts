import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type CreateTermInput,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type SetActiveTermInput,
  type SetGradingPeriodReleaseInput,
  type SetGradingPeriodStatusInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import {
  SHEET_HEADERS,
  type SheetRow,
} from './sheetStore.js';
import { invalidateStudentTermsCache } from './studentPortalCache.js';
import {
  buildTermDto,
  buildTermDtoFromControlMap,
  getTermRowOrThrow,
  indexPeriodControlsByTerm,
  loadTermSnapshot,
  parseOverrideUnlocks,
} from './termSnapshot.js';

const VALID_PERIOD_STATUSES = new Set<GradingPeriodStatus>([
  'hidden',
  'open',
  'locked',
]);

function upsertPeriodControl(
  ctx: ServiceContext,
  termId: string,
  periodKey: GradingPeriodKey,
  nowIso: string,
  patch: { status?: GradingPeriodStatus; studentReleased?: boolean },
): void {
  const incomingStatus = patch.status;
  const incomingReleased =
    patch.studentReleased !== undefined
      ? patch.studentReleased
        ? 'true'
        : 'false'
      : undefined;

  ctx.store.upsertRows(
    'PeriodControls',
    ['term_id', 'period_key'],
    [
      {
        term_id: termId,
        period_key: periodKey,
        status: incomingStatus ?? 'hidden',
        updated_at: nowIso,
        student_released: incomingReleased ?? 'false',
      },
    ],
    {
      merge: (existing, incoming) => ({
        ...existing,
        status: incomingStatus ?? existing.status ?? 'hidden',
        updated_at: incoming.updated_at ?? existing.updated_at ?? '',
        student_released:
          incomingReleased ?? existing.student_released ?? 'false',
      }),
    },
  );
}

export function createTermPeriodService(ctx: ServiceContext) {
  return {
    listTerms(token: string): AcademicTerm[] {
      const accountRow = requireAuthenticatedRow(ctx, token);
      const role: AccountRole =
        accountRow.role === 'admin' ? 'admin' : 'teacher';
      const terms = ctx.store.getRows('Terms');
      const controlsByTerm = indexPeriodControlsByTerm(
        ctx.store.getRows('PeriodControls'),
      );
      return terms.map((term) =>
        buildTermDtoFromControlMap(
          term,
          controlsByTerm.get(term.term_id ?? ''),
          role,
        ),
      );
    },

    createTerm(input: CreateTermInput): AcademicTerm {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const academicYear = input.academicYear.trim();
        const termNumber = input.termNumber.trim();
        const displayLabel =
          input.displayLabel.trim() || `${termNumber}/${academicYear}`;

        if (!academicYear || !termNumber) {
          throw new ApiError('VALIDATION_ERROR', 'กรุณากรอกปีการศึกษาและภาคเรียน');
        }

        const duplicate = ctx.store
          .getRows('Terms')
          .some(
            (t) =>
              t.academic_year === academicYear && t.term_number === termNumber,
          );
        if (duplicate) {
          throw new ApiError('CONFLICT', `ภาคเรียน ${displayLabel} มีอยู่ในระบบแล้ว`);
        }

        const nowIso = ctx.clock.now().toISOString();
        const activate = Boolean(input.activate);
        if (activate) {
          ctx.store.updateRows(
            'Terms',
            (row) => row.is_active === 'true',
            (row) => ({ ...row, is_active: 'false' }),
          );
        }

        const termId = ctx.crypto.randomId();
        const termRow: SheetRow = {
          term_id: termId,
          academic_year: academicYear,
          term_number: termNumber,
          display_label: displayLabel,
          is_active: activate ? 'true' : 'false',
          created_at: nowIso,
        };
        ctx.store.appendRows('Terms', [termRow]);

        ctx.store.ensureSheet('PeriodControls', SHEET_HEADERS.PeriodControls);
        const controlRows: SheetRow[] = GRADING_PERIOD_ORDER.map(
          (periodKey) => ({
            term_id: termId,
            period_key: periodKey,
            status: 'hidden',
            updated_at: nowIso,
            student_released: 'false',
          }),
        );
        ctx.store.appendRows('PeriodControls', controlRows);
        invalidateStudentTermsCache(ctx);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'CREATE_TERM',
          termId,
          { displayLabel, activate },
          nowIso,
        );

        return buildTermDto(termRow, controlRows, 'admin');
      });
    },

    setActiveTerm(input: SetActiveTermInput): AcademicTerm {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const target = getTermRowOrThrow(ctx.store, input.termId);
        const nowIso = ctx.clock.now().toISOString();

        ctx.store.updateRows(
          'Terms',
          () => true,
          (row) => ({
            ...row,
            is_active: row.term_id === input.termId ? 'true' : 'false',
          }),
        );
        invalidateStudentTermsCache(ctx);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'SET_ACTIVE_TERM',
          input.termId,
          { displayLabel: target.display_label },
          nowIso,
        );

        return loadTermSnapshot(ctx.store, input.termId).toTermDto('admin');
      });
    },

    setGradingPeriodStatus(input: SetGradingPeriodStatusInput): AcademicTerm {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        getTermRowOrThrow(ctx.store, input.termId);
        if (!GRADING_PERIOD_ORDER.includes(input.periodKey)) {
          throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนไม่ถูกต้อง');
        }
        if (!VALID_PERIOD_STATUSES.has(input.status)) {
          throw new ApiError('VALIDATION_ERROR', 'สถานะช่วงคะแนนไม่ถูกต้อง');
        }

        const nowIso = ctx.clock.now().toISOString();
        upsertPeriodControl(ctx, input.termId, input.periodKey, nowIso, {
          status: input.status,
        });

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'SET_PERIOD_STATUS',
          input.termId,
          { periodKey: input.periodKey, status: input.status },
          nowIso,
        );

        ctx.store.updateRows(
          'TeachingAssignments',
          (row) => row.term_id === input.termId,
          (row) => {
            const overrides = parseOverrideUnlocks(row);
            if (!overrides[input.periodKey]) {
              return row;
            }
            delete overrides[input.periodKey];
            return {
              ...row,
              override_unlock_json: JSON.stringify(overrides),
              updated_at: nowIso,
            };
          },
        );

        return loadTermSnapshot(ctx.store, input.termId).toTermDto('admin');
      });
    },

    setGradingPeriodRelease(input: SetGradingPeriodReleaseInput): AcademicTerm {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const termRow = getTermRowOrThrow(ctx.store, input.termId);
        if (!GRADING_PERIOD_ORDER.includes(input.periodKey)) {
          throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนไม่ถูกต้อง');
        }

        const nowIso = ctx.clock.now().toISOString();
        upsertPeriodControl(ctx, input.termId, input.periodKey, nowIso, {
          studentReleased: input.released,
        });
        invalidateStudentTermsCache(ctx);

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'SET_SCORE_RELEASE',
          input.termId,
          {
            displayLabel: termRow.display_label ?? '',
            periodKey: input.periodKey,
            released: input.released,
          },
          nowIso,
        );

        return loadTermSnapshot(ctx.store, input.termId).toTermDto('admin');
      });
    },
  };
}
