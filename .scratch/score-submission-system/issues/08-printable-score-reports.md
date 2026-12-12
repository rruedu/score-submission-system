# 08: Printable Score Reports — Class Summary & Individual Slips

**What to build:** Enable a Teacher to generate and print (or Save as PDF via browser print layout) a Score Report at any time for visible (`Open` or `Locked`) Grading Periods of a Teaching Assignment—regardless of whether Submission Status is `Draft` or `Submitted`—supporting both a whole-class A4 summary table and multi-up individual Student/parent notification slips with signature lines.

**Blocked by:** 06: Spreadsheet-Style Score Entry, Batch Save & Explicit Submission

**Status:** ready-for-agent

- [ ] Teacher can open the Score Report view for any of their Teaching Assignments at any time (including `Draft` status and past read-only terms), displaying only visible (`Open` or `Locked`) Grading Periods and never exposing `Hidden` periods.
- [ ] Teacher can switch between Class Summary mode (one A4-formatted table with subject metadata, Teacher name, print date, Student list, selectable visible period columns, and cumulative subtotal) and Individual Slip mode (multi-up per-Student cards showing period scores vs max scores and parent/teacher signature lines).
- [ ] Blank Score Entries render cleanly as unentered (e.g. `-` or blank) rather than `0`, preserving the `0` vs unset distinction on printed reports.
- [ ] Print stylesheet (`@media print`) hides navigation chrome, buttons, and controls, formats clean page breaks for both whole-class tables and individual slips, and renders Thai typography legibly.
- [ ] Vitest tests verify visible-period filtering, Draft-status printability, `0` vs blank display, and switching between Class Summary and Individual Slip layouts via the `ApiClient` seam.
