# 09: Admin Submission Dashboard, Override Unlock & Consolidated Export

**What to build:** Enable an Admin to monitor school-wide Submission Status across every Teaching Assignment and Grading Period on a filterable dashboard, grant or revoke per-assignment per-period unlock overrides (logged in `AuditLogs`), and export `.xlsx` files either for an individual Teaching Assignment or as a consolidated summary across all subjects in a room/grade level for an Academic Term.

**Blocked by:** 06: Spreadsheet-Style Score Entry, Batch Save & Explicit Submission

**Status:** ready-for-agent

- [ ] Admin dashboard lists all Teaching Assignments for a selected Academic Term with filter controls (grade level, room, Teacher, Grading Period, Submission Status) and clear status indicators (`not_started`, `draft`, `submitted`) plus completion counts.
- [ ] Admin can toggle a per-assignment, per-period unlock override so a specific Teaching Assignment's globally `Locked` period becomes `Open` for that Teacher until revoked (or until globally changed), with every override recorded in `AuditLogs`.
- [ ] Backend effective-period resolution honors active per-assignment unlock overrides in the Active Academic Term while still keeping past Academic Terms read-only.
- [ ] Admin can inspect any Teaching Assignment's Score Entries and export a single Teaching Assignment `.xlsx` file or a consolidated `.xlsx` workbook summarizing all Teaching Assignments for a selected room/grade level in the Academic Term.
- [ ] Non-Admin requests to dashboard, override unlock, or school-wide export endpoints are rejected by the backend.
- [ ] Vitest tests verify dashboard status aggregation, per-assignment unlock override precedence over global locks, audit logging, and single/consolidated `.xlsx` export data assembly through `SheetStore` and `ApiClient` seams.
