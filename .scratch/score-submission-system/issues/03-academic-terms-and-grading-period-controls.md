# 03: Academic Terms & Global Grading Period Controls

**What to build:** Enable an Admin to create Academic Terms, designate one Active Academic Term (keeping historical terms read-only), and manage the global visibility/editability state (`Hidden`, `Open`, or `Locked`) of each of the four Grading Periods (`Pre-Midterm`, `Midterm`, `Post-Midterm`, `Final`) for a term, with server-side enforcement that strips `Hidden` Grading Period information from Teacher queries.

**Blocked by:** 01: Walking Skeleton — Repo Bootstrap, Workbook Setup, Login & Password Change

**Status:** ready-for-agent

- [ ] Admin can create Academic Terms (academic year, term number, display label) and switch which Academic Term is designated as active (ensuring at most one active Academic Term at a time).
- [ ] Newly created Academic Terms initialize all four Grading Periods (`Pre-Midterm`, `Midterm`, `Post-Midterm`, `Final`) in `PeriodControls` as `Hidden` by default.
- [ ] Admin can transition any Grading Period of the Active Academic Term between `Hidden`, `Open`, and `Locked`, with each change recorded in `AuditLogs`.
- [ ] Queries scoped to non-active (past) Academic Terms treat all visible periods as `Locked` (read-only).
- [ ] Teacher-facing endpoints omit `Hidden` Grading Periods when returning term/period metadata and reject non-Admin attempts to alter terms or global period states.
- [ ] Vitest tests verify single-active-term switching, period state transitions, past-term read-only enforcement, and server-side filtering via `SheetStore` and `ApiClient` seams.
