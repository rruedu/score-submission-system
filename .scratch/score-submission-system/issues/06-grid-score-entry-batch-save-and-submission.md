# 06: Spreadsheet-Style Score Entry, Batch Save & Explicit Submission

**What to build:** Deliver the core spreadsheet-like scoring experience for a Teaching Assignment where `Hidden` Grading Periods are invisible, `Open` Grading Periods are editable, and `Locked` Grading Periods are read-only; Teachers can type or paste decimal Score Entries (`0` distinct from blank, validated `0` to max score), save drafts in a single batch with unsaved-changes warnings, and explicitly confirm Submission Status (`Submitted`) once all active Students have Score Entries for an `Open` period.

**Blocked by:** 05: Teacher Teaching Assignment Setup & Dynamic Student Roster

**Status:** ready-for-agent

- [ ] Loading a Teaching Assignment strips `Hidden` Grading Period columns and values on the backend and renders only `Open` (editable) and `Locked` (read-only) Grading Periods plus a live visible subtotal on the frontend.
- [ ] Spreadsheet-like grid supports keyboard navigation, multi-cell copy-paste, decimal Score Entries, blank vs `0` distinction (blank does not turn into `0`), and immediate validation rejecting negative numbers or values exceeding that period's max score.
- [ ] Edits remain buffered locally with an unsaved-changes badge and browser navigation/unload warning until the Teacher clicks Save (batch save), sending changed entries in one GAS request under `LockService` and setting incomplete/edited Open periods' Submission Status to `Draft`.
- [ ] Backend rejects any write targeting a `Hidden` or `Locked` Grading Period, a non-active Academic Term, an out-of-range score, or an assignment owned by another Teacher.
- [ ] Teacher can explicitly click Submit for an `Open` Grading Period only when every `active` Student in the Teaching Assignment has a non-blank Score Entry for that period, updating Submission Status to `Submitted` and logging in `AuditLogs` (while still allowing re-edits and re-saves until an Admin locks the period).
- [ ] Vitest tests verify `0` vs blank persistence, period visibility/write guards, batch save behavior, unsaved-change warning state, and Draft-to-Submitted completeness checks via `SheetStore` and `ApiClient` seams.
