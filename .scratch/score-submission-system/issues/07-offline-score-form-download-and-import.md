# 07: Offline Score Form Download & Validated Import (.xlsx / .csv)

**What to build:** Enable a Teacher to download an `.xlsx` (primary) or `.csv` (UTF-8 BOM) Score Form for a Teaching Assignment pre-populated with active Student codes, names, and visible Grading Period columns, and then upload a filled file to preview parsed diffs and row validation errors before batch-importing updates strictly into currently `Open` Grading Periods (preserving existing values for blank cells by default, with an explicit opt-in toggle to clear blanks).

**Blocked by:** 06: Spreadsheet-Style Score Entry, Batch Save & Explicit Submission

**Status:** ready-for-agent

- [ ] Downloading a Score Form generates an `.xlsx` or UTF-8 BOM `.csv` file containing Teaching Assignment header metadata, active Students sorted by seat number/student code, `student_code` as the matching column, and columns only for visible (`Open` and `Locked`) Grading Periods with existing Score Entries pre-filled and `Locked` columns clearly labeled read-only.
- [ ] Uploading an `.xlsx` or `.csv` Score Form parses the file client-side, matches rows by `student_code`, highlights validation errors (unmatched `student_code`, non-numeric values, negative scores, or scores exceeding period max), and ignores any changes in `Locked` or non-open columns.
- [ ] Preview displays before/after diffs for `Open` Grading Periods and defaults to preserving existing system Score Entries when a cell in the uploaded file is blank, with a toggle allowing the Teacher to explicitly clear blank cells instead.
- [ ] Confirming import applies valid `Open`-period updates into the batch-save flow (or saves directly) while backend re-enforces `Open`-only period guards.
- [ ] Vitest tests verify `.xlsx` and `.csv` round-trip generation/parsing, Thai UTF-8 BOM handling, `Locked`-column tampering immunity, blank-preservation vs clear-blanks toggle, and invalid row rejection through `ApiClient` and `SheetStore` seams.
