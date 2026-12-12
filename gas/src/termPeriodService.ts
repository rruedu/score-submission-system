import {
  ApiError,
  GRADING_PERIOD_ORDER,
  type AcademicTerm,
  type AccountRole,
  type CreateTermInput,
  type GradingPeriodKey,
  type GradingPeriodStatus,
  type PeriodControl,
  type SetActiveTermInput,
  type SetGradingPeriodStatusInput,
} from '@shared/index.js';
import {
  appendAuditLog,
  requireAdminRow,
  requireAuthenticatedRow,
  type ServiceContext,
} from './context.js';
import type { SheetRow } from './sheetStore.js';

const VALID_PERIOD_STATUSES = new Set<GradingPeriodStatus>([
  'hidden',
  'open',
  'locked',
]);

export function parsePeriodStatus(raw: string | undefined): GradingPeriodStatus {
  if (raw === 'open' || raw === 'locked') {
    return raw;
  }
  return 'hidden';
}

export function buildTermDto(
  termRow: SheetRow,
  controlRows: readonly SheetRow[],
  viewerRole: AccountRole,
): AcademicTerm {
  const isActive = termRow.is_active === 'true';
  const byKey = new Map<string, SheetRow>();
  for (const row of controlRows) {
    if (row.term_id === termRow.term_id) {
      byKey.set(row.period_key ?? '', row);
    }
  }

  const periodControls: PeriodControl[] = [];
  for (const periodKey of GRADING_PERIOD_ORDER) {
    const rawControl = byKey.get(periodKey);
    const rawStatus = parsePeriodStatus(rawControl?.status);
    if (viewerRole === 'teacher') {
      if (rawStatus === 'hidden') {
        continue;
      }
      periodControls.push({
        periodKey,
        status: isActive ? rawStatus : 'locked',
        updatedAt: rawControl?.updated_at ?? '',
      });
    } else {
      periodControls.push({
        periodKey,
        status: rawStatus,
        updatedAt: rawControl?.updated_at ?? '',
      });
    }
  }

  return {
    id: termRow.term_id ?? '',
    academicYear: termRow.academic_year ?? '',
    termNumber: termRow.term_number ?? '',
    displayLabel: termRow.display_label ?? '',
    isActive,
    createdAt: termRow.created_at ?? '',
    periodControls,
  };
}

export function createTermPeriodService(ctx: ServiceContext) {
  const getTermOrThrow = (termId: string): SheetRow => {
    const row = ctx.store.getRows('Terms').find((t) => t.term_id === termId);
    if (!row) {
      throw new ApiError('NOT_FOUND', 'ไม่พบข้อมูลภาคเรียน');
    }
    return row;
  };

  return {
    listTerms(token: string): AcademicTerm[] {
      return ctx.store.withLock(() => {
        const accountRow = requireAuthenticatedRow(ctx, token);
        const role: AccountRole =
          accountRow.role === 'admin' ? 'admin' : 'teacher';
        const terms = ctx.store.getRows('Terms');
        const controls = ctx.store.getRows('PeriodControls');
        return terms.map((term) => buildTermDto(term, controls, role));
      });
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

        const controlRows: SheetRow[] = GRADING_PERIOD_ORDER.map(
          (periodKey) => ({
            term_id: termId,
            period_key: periodKey,
            status: 'hidden',
            updated_at: nowIso,
          }),
        );
        ctx.store.appendRows('PeriodControls', controlRows);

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
        const target = getTermOrThrow(input.termId);
        const nowIso = ctx.clock.now().toISOString();

        ctx.store.updateRows(
          'Terms',
          () => true,
          (row) => ({
            ...row,
            is_active: row.term_id === input.termId ? 'true' : 'false',
          }),
        );

        appendAuditLog(
          ctx,
          adminRow.user_id ?? '',
          'SET_ACTIVE_TERM',
          input.termId,
          { displayLabel: target.display_label },
          nowIso,
        );

        const updatedTerm = getTermOrThrow(input.termId);
        return buildTermDto(
          updatedTerm,
          ctx.store.getRows('PeriodControls'),
          'admin',
        );
      });
    },

    setGradingPeriodStatus(input: SetGradingPeriodStatusInput): AcademicTerm {
      return ctx.store.withLock(() => {
        const adminRow = requireAdminRow(ctx, input.token);
        const termRow = getTermOrThrow(input.termId);
        if (!GRADING_PERIOD_ORDER.includes(input.periodKey)) {
          throw new ApiError('VALIDATION_ERROR', 'ช่วงคะแนนไม่ถูกต้อง');
        }
        if (!VALID_PERIOD_STATUSES.has(input.status)) {
          throw new ApiError('VALIDATION_ERROR', 'สถานะช่วงคะแนนไม่ถูกต้อง');
        }

        const nowIso = ctx.clock.now().toISOString();
        const updatedCount = ctx.store.updateRows(
          'PeriodControls',
          (row) =>
            row.term_id === input.termId && row.period_key === input.periodKey,
          (row) => ({
            ...row,
            status: input.status,
            updated_at: nowIso,
          }),
        );

        if (updatedCount === 0) {
          ctx.store.appendRows('PeriodControls', [
            {
              term_id: input.termId,
              period_key: input.periodKey as GradingPeriodKey,
              status: input.status,
              updated_at: nowIso,
            },
          ]);
        }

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
            if (!row.override_unlock_json) {
              return row;
            }
            try {
              const overrides = JSON.parse(row.override_unlock_json) as Record<
                string,
                boolean
              >;
              if (!overrides[input.periodKey]) {
                return row;
              }
              delete overrides[input.periodKey];
              return {
                ...row,
                override_unlock_json: JSON.stringify(overrides),
                updated_at: nowIso,
              };
            } catch {
              return row;
            }
          },
        );

        return buildTermDto(
          termRow,
          ctx.store.getRows('PeriodControls'),
          'admin',
        );
      });
    },
  };
}
