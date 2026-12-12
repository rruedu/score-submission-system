# 01: Walking Skeleton — Repo Bootstrap, Workbook Setup, Login & Password Change

**What to build:** Initialize the project repository (linked to the `rruedu/score-submission-system` GitHub repository and GitHub Pages deployment workflow, plus GAS project linkage with the configured Script ID and Spreadsheet ID), implement the one-time backend workbook setup that creates the core sheet tabs and initial Admin account, and deliver end-to-end authentication (salted SHA-256 login, opaque session token validation, logout, and self-service password change) across the GAS Web App backend and Vite+TypeScript frontend using the `ApiClient` and `SheetStore` testing seams.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Running the one-time backend setup initializes the spreadsheet tabs (`Users`, `Terms`, `PeriodControls`, `Students`, `TeachingAssignments`, `Scores`, `Sessions`, `AuditLogs`) idempotently with header rows and an initial active Admin account.
- [ ] Frontend communicates with the GAS Web App using `POST` JSON payloads with `Content-Type: text/plain` (avoiding `OPTIONS` preflight) through the `ApiClient` interface.
- [ ] Backend services interact with persistence strictly through the `SheetStore` interface backed by `LockService` in the GAS adapter.
- [ ] An Admin or Teacher can log in with username and password, receive an expiring session token, stay authenticated across page reloads until logout/expiry, and see role-appropriate landing navigation (`Admin` vs `Teacher`).
- [ ] Disabled accounts, wrong credentials, and expired or invalid session tokens are rejected by backend endpoints without leaking sensitive details.
- [ ] An authenticated Admin or Teacher can change their own password (verifying current password), and subsequent logins require the new password.
- [ ] Automated Vitest tests cover both backend auth/setup behavior via in-memory `SheetStore` and frontend login/logout/password-change flows via in-memory `ApiClient`.
