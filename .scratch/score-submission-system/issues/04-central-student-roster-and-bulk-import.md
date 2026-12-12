# 04: Central Student Roster & Bulk Import

**What to build:** Enable an Admin to manage the school's central Student roster partitioned by Academic Term, grade level, and room—supporting creating, editing, marking Students as withdrawn/transferred, and bulk-importing Student lists from `.xlsx` or `.csv` files with row-level validation preview—so every Teaching Assignment shares one authoritative Student list.

**Blocked by:** 03: Academic Terms & Global Grading Period Controls

**Status:** ready-for-agent

- [ ] Admin can browse and filter the central Student roster by Academic Term, grade level, and room.
- [ ] Admin can add a single Student (student code, full name, grade level, room, seat number), edit Student details, and toggle Student status between `active` and `withdrawn`.
- [ ] Admin can upload an `.xlsx` or `.csv` file of Students for a target Academic Term, preview parsed rows with validation errors (such as missing student code/name/grade/room or duplicate student code within the same term), and import valid rows in a batch.
- [ ] Roster queries expose the distinct grade levels and rooms available for an Academic Term so Teachers can select them when configuring Teaching Assignments.
- [ ] Student additions, updates, withdrawals, and bulk imports are restricted to Admins and logged in `AuditLogs`.
- [ ] Vitest tests verify term/room partitioning, duplicate student-code handling, withdrawal status updates, and `.xlsx`/`.csv` import preview/commit through `SheetStore` and `ApiClient` seams.
