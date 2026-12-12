# 05: Teacher Teaching Assignment Setup & Dynamic Student Roster

**What to build:** Enable a Teacher to create and view their Teaching Assignments in the Active Academic Term (selecting a grade level and room from the central Student roster and configuring subject code, subject name, and max scores for all four Grading Periods summing to 100), edit max scores within safety guards, browse past Academic Terms in read-only mode, and view the room's Student list dynamically synchronized with the central roster.

**Blocked by:** 03: Academic Terms & Global Grading Period Controls, 04: Central Student Roster & Bulk Import

**Status:** ready-for-agent

- [ ] Teacher can view their own Teaching Assignments in the Active Academic Term and switch to past Academic Terms in read-only mode (never seeing another Teacher's assignments).
- [ ] Teacher can create a Teaching Assignment in the Active Academic Term by choosing an existing grade level and room, entering subject code and subject name, and setting non-negative max scores for `Pre-Midterm`, `Midterm`, `Post-Midterm`, and `Final` that sum to `100`.
- [ ] Creation and editing are rejected on both frontend and backend if the four max scores do not sum to `100` or if the target Academic Term is not active.
- [ ] Teacher can update a Teaching Assignment's subject info or max scores later only for Grading Periods that are not `Locked`, and only when no existing non-blank Score Entry (including historical entries from withdrawn Students) exceeds the proposed new max score.
- [ ] Opening a Teaching Assignment dynamically resolves its Student list from the central `Students` tab for that `(term, grade_level, room)`: newly added `active` Students appear automatically, and `withdrawn` Students are hidden from active display while their existing `Scores` rows remain preserved.
- [ ] Vitest tests verify ownership isolation, 100-point sum validation, max-score edit guards against Locked periods and existing scores, and dynamic roster synchronization via `SheetStore` and `ApiClient` seams.
