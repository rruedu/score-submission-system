# Score Submission System (ระบบส่งผลคะแนน)

Status: ready-for-agent

## Problem Statement

Teachers currently lack a unified, controlled workflow to configure their subjects, collect scores across the four school assessment phases (Pre-Midterm, Midterm, Post-Midterm, and Final), and submit them on schedule without accidentally editing locked periods or maintaining inconsistent student lists across spreadsheets. At the same time, school academic staff (Admins) struggle to control when each assessment window opens or closes, track which teachers have actually completed and submitted their scores, maintain a single accurate student roster, and compile school-wide summaries without manual copy-pasting across files.

## Solution

Build a web-based Score Submission System with a static TypeScript frontend hosted on GitHub Pages and a Google Apps Script (GAS) Web App backend backed by a single Google Sheets workbook. Admins manage Teacher accounts, Academic Terms, the central Student roster, and global or per-assignment Grading Period open/lock states, while tracking Submission Status across the school and exporting `.xlsx` reports. Teachers log in to configure their Teaching Assignments (grade level, room, subject code, subject name, and max scores summing to 100 across the four Grading Periods), enter Score Entries in a spreadsheet-like table or via `.xlsx`/`.csv` Score Form download and upload, confirm Submission Status, and print Score Reports (both class summary and individual parent/student slips) for visible Grading Periods.

## User Stories

1. As an Admin, I want to run a one-time setup action on the backend workbook, so that all required sheets and an initial Admin account are provisioned automatically.
2. As an Admin, I want to log in with my username and password, so that I can access school-wide academic administration tools securely.
3. As an Admin, I want to create, edit, enable/disable, and reset passwords for Teacher accounts individually, so that only authorized staff can access the system without open self-registration.
4. As an Admin, I want to bulk-import Teacher accounts from an `.xlsx` or `.csv` file with row-level validation preview, so that onboarding all school Teachers takes minutes instead of manual entry.
5. As an Admin, I want to create Academic Terms and designate one Active Academic Term, so that all Teachers work in the current term while past terms remain viewable read-only.
6. As an Admin, I want to add, edit, mark as withdrawn/transferred, and bulk-import Student records (`.xlsx`/`.csv`) partitioned by Academic Term, grade level, and room, so that every Teaching Assignment shares one authoritative Student roster.
7. As an Admin, I want to control the global state of each of the four Grading Periods (Pre-Midterm, Midterm, Post-Midterm, Final) per Academic Term between Hidden, Open, and Locked, so that Teachers only see and enter scores during approved windows.
8. As an Admin, I want to temporarily unlock a specific Grading Period for an individual Teaching Assignment as an override, so that a Teacher can make an approved correction after a global deadline without reopening the period for everyone.
9. As an Admin, I want to view a dashboard showing every Teaching Assignment's Submission Status across each Grading Period (not started, Draft, or Submitted), so that I can follow up with Teachers before deadlines.
10. As an Admin, I want to export `.xlsx` files either per Teaching Assignment or as a consolidated summary by room and Academic Term, so that academic affairs can archive and review school-wide results cleanly.
11. As a Teacher, I want to log in with my Admin-provisioned username and password and change my own password afterward, so that my account remains secure.
12. As a Teacher, I want to view my Teaching Assignments in the Active Academic Term and switch to past Academic Terms in read-only mode, so that I can manage current work and review historical records.
13. As a Teacher, I want to create a Teaching Assignment by selecting a grade level and room from the active Student roster and specifying the subject code, subject name, and max scores for all four Grading Periods summing to 100, so that the scoring structure is established upfront.
14. As a Teacher, I want to edit my Teaching Assignment's max scores later only for Grading Periods that are not Locked, provided the total remains 100 and no existing Score Entry exceeds the new max, so that I have flexibility without corrupting recorded scores.
15. As a Teacher, I want the Student list in my Teaching Assignment to stay dynamically synchronized with the central Student roster for that room (showing newly added Students as blank and hiding withdrawn Students while preserving their historical Score Entries), so that mid-term roster changes require no manual syncing.
16. As a Teacher, I want Hidden Grading Periods to be completely invisible, Open Grading Periods to be editable, and Locked Grading Periods to remain visible in read-only mode, so that I can check cumulative mid-term progress without altering closed scores.
17. As a Teacher, I want to enter Score Entries in a spreadsheet-like table supporting decimals, keyboard navigation, and copy-paste, with blank distinct from `0` and instant validation between `0` and each period's max score, so that web entry feels fast and error-free.
18. As a Teacher, I want my table edits to stay locally buffered with an unsaved-changes indicator and browser leave warning until I click Save (batch save), so that I do not hit backend latency or quota issues on every keystroke.
19. As a Teacher, I want to download an `.xlsx` or `.csv` Score Form pre-populated with Student codes, names, and columns for visible Grading Periods, so that I can fill in scores offline in Excel.
20. As a Teacher, I want to upload a filled `.xlsx` or `.csv` Score Form, preview parsed rows with validation errors highlighted (such as out-of-range values or unmatched Student codes), and import updates only into currently Open Grading Periods while preserving existing values for blank cells (with an explicit option to clear blanks if desired), so that offline imports never overwrite locked periods or wipe data accidentally.
21. As a Teacher, I want to save Score Entries as Draft while partially complete and explicitly click Submit when all active Students have Score Entries for an Open Grading Period (while still able to edit and re-save until the Admin locks the period), so that Admins see accurate completion status.
22. As a Teacher, I want to print or save as PDF a Score Report at any time for Grading Periods that are visible (Open or Locked), choosing between a whole-class summary table and individual Student/parent notification slips with signature lines, so that I can share mid-term or pre-midterm progress with Students and parents even before final submission.

## Implementation Decisions

- **Monorepo Layout and Deployment Topology (ADR-0001):** Organize the project as a single repository containing a Vite + TypeScript static frontend application (deployed to GitHub Pages via GitHub Actions) and a Google Apps Script Web App backend deployed as `Execute as: Me` and `Who has access: Anyone`.
- **GAS Transport and CORS Avoidance:** The frontend communicates with the GAS Web App using `POST` requests serialized as JSON with `Content-Type: text/plain` (avoiding browser `OPTIONS` preflight requests, which GAS Web Apps do not support) and routes actions via an explicit action envelope.
- **Authentication and Session Model (ADR-0002):** Passwords are stored salted and hashed (SHA-256 with per-user salt) in the `Users` tab. Login issues an opaque expiring session token stored in the `Sessions` tab (and optionally cached in GAS `CacheService` for low-latency verification). Every authenticated backend action validates the session token and enforces role authorization (`Admin` vs `Teacher`) and Teaching Assignment ownership on the server side—never trusting client-side visibility alone.
- **Google Sheets Data Model (Single Workbook, 8 Tabs):**
  - `Users`: account ID, username, salt, password hash, full name, role (`admin` | `teacher`), active status, timestamps.
  - `Terms`: term ID, academic year, term number, display label, is-active flag, created timestamp.
  - `PeriodControls`: term ID, grading period key (`pre_midterm` | `midterm` | `post_midterm` | `final`), global status (`hidden` | `open` | `locked`), updated timestamp.
  - `Students`: student ID, term ID, student code, prefix/full name, grade level, room, seat number, status (`active` | `withdrawn`).
  - `TeachingAssignments`: assignment ID, term ID, teacher ID, grade level, room, subject code, subject name, four max-score fields (`max_pre_midterm`, `max_midterm`, `max_post_midterm`, `max_final`), per-period override unlock flags, per-period submission state (`not_started` | `draft` | `submitted`) with submitted timestamps.
  - `Scores`: score ID, assignment ID, student ID, four score fields (`pre_midterm`, `midterm`, `post_midterm`, `final`, stored as numeric strings or empty for blank), updated timestamp, updated by.
  - `Sessions`: token hash, user ID, expires timestamp.
  - `AuditLogs`: log ID, actor user ID, action type, target entity ID, summary payload, timestamp (recording key Admin overrides, locks, imports, and score submissions).
- **Spreadsheet Concurrency and Batch Writes:** All mutating backend endpoints acquire a GAS script lock (`LockService`) around read-modify-write cycles and write changed rows in batched `Range.setValues` calls to minimize Sheets API latency and prevent concurrent overwrite corruption.
- **Domain Rule Enforcement (Backend + Frontend Parity):**
  - Teaching Assignment creation and max-score updates validate that all four max scores are non-negative numbers summing to exactly `100`, that Locked periods' max scores cannot be changed, and that a new max score is not below any existing non-blank Score Entry (including withdrawn Students' historical scores).
  - Effective period state for a Teaching Assignment resolves as: if the Academic Term is not the Active Term, all visible periods are `locked`; otherwise, if an Admin override unlock is active for that period on that assignment, it is `open`; otherwise, it inherits the term's global state in `PeriodControls`.
  - Score Entry mutations reject writes to any period whose effective state is not `open`, reject negative values or values exceeding the period's max score, and treat `""` / `null` as unset (never coerced to `0`).
  - Submitting a period (`Submitted`) requires every `active` Student in that Teaching Assignment's `(term, grade_level, room)` to have a non-blank Score Entry for that period.
- **Client-Side `.xlsx`/`.csv` Score Form & Bulk Import/Export:** Use a client-side spreadsheet library (SheetJS) in the Vite frontend for generating and parsing `.xlsx` and `.csv` files. Downloaded Score Forms embed `student_code` as the matching key and include columns only for Grading Periods that are `open` or `locked` (marking `locked` columns read-only/informational). During Score Form upload, the frontend validates every row locally, previews diffs, allows toggling whether blank cells clear existing scores, and submits only Open period changes in one batch request to the backend (which re-enforces Open-only period rules).
- **Client-Side Score Report Printing:** Render both whole-class summary tables (selectable visible periods plus cumulative subtotal) and multi-up individual Student notification slips with parent/teacher signature blocks directly in the browser using dedicated CSS print rules (`@media print`) so Teachers can print or save PDFs instantly without backend PDF generation.
- **Frontend & Backend Seams:**
  - Frontend communicates exclusively through an `ApiClient` interface encapsulating auth, term/period queries, Teacher assignment/score/submission operations, and Admin management/export operations, backed by an HTTP GAS adapter in production.
  - Backend business logic (`AuthService`, `TermPeriodService`, `RosterService`, `AssignmentScoreService`, `AdminDashboardService`) depends exclusively on a `SheetStore` persistence interface and clock/crypto abstractions, backed by a Google Sheets + GAS `LockService` adapter in production.

## Testing Decisions

- **Testing Philosophy:** Tests verify observable external behavior through the two high-level seams (`ApiClient` on the frontend, `SheetStore` on the backend) rather than internal component state or Google Sheets cell coordinates. No tests assert internal helpers or mock private methods.
- **Frontend Tests (Vitest + Testing Library / In-Memory `ApiClient`):**
  - Exercise end-to-end UI workflows against an in-memory fake `ApiClient` that enforces the same domain invariants: login/password change, Teaching Assignment creation with 100-point sum validation, Hidden/Open/Locked period rendering, spreadsheet table edits with Batch Save and unsaved-changes guard, Draft vs Submit gating, `.xlsx`/`.csv` Score Form round-trip (generate → parse → preview errors → merge Open-only → optional clear-blanks), Admin dashboard filtering/unlock overrides/bulk student-teacher imports, and Score Report print view rendering (both class table and individual slips for visible periods).
- **Backend Tests (Vitest / In-Memory `SheetStore`):**
  - Exercise all GAS service handlers against an in-memory `SheetStore`: password hashing & expired/invalid token rejection, role enforcement (Teacher blocked from Admin endpoints and from other Teachers' assignments), Dynamic Student roster resolution (new active Students appear, withdrawn Students stay hidden while preserving historical scores), period visibility filtering (Hidden periods stripped from Teacher responses and rejected on write), max-score edit guards, batch score upsert & `0` vs blank semantics, submission completeness checks, Admin global lock + per-assignment override precedence, and consolidated room/term export assembly.
- **Prior Art:** This is a greenfield repository with no pre-existing test suite; the Vitest + in-memory seam adapter pattern established here becomes the codebase's standard testing convention.

## Out of Scope

- Google Sign-In / OAuth2 authentication (covered by ADR-0002).
- Teacher self-registration or automated email-based password recovery.
- Co-teaching (multiple Teachers sharing one Teaching Assignment) or cross-room/elective Teaching Assignments mixing Students from different rooms.
- Sub-item / indicator-level score breakdowns inside any of the four Grading Periods.
- Letter grades, GPA calculations, or special academic status codes (`ร`, `มส`, `ขส`) in Score Entries.
- Per-cell real-time auto-save or collaborative multi-user live cursors.
- Automated background notifications (LINE / email alerts) when periods open or deadlines approach.

## Further Notes

- **GAS Deployment Caveat:** GAS Web App deployments require re-publishing a new version when backend code changes; include clear setup/deployment instructions alongside the initial workbook setup function.
- **Thai Text in CSV:** When exporting or generating `.csv` files for Excel users, prepend a UTF-8 BOM (`\uFEFF`) so Thai names render cleanly when opened directly in Microsoft Excel, while keeping `.xlsx` as the primary format.
