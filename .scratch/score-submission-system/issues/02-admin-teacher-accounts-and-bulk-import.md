# 02: Admin Teacher Account Management & Bulk Import

**What to build:** Enable an Admin to view, create, edit, enable/disable, and reset passwords for Teacher accounts individually, as well as bulk-import Teacher accounts from `.xlsx` or `.csv` files with client-side parsing and row-level validation preview before committing to the `Users` tab and recording entries in `AuditLogs`.

**Blocked by:** 01: Walking Skeleton — Repo Bootstrap, Workbook Setup, Login & Password Change

**Status:** ready-for-agent

- [ ] Only authenticated Admins can access Teacher account management endpoints and views; Teacher requests to these endpoints are rejected.
- [ ] Admin can list all Teacher accounts with username, full name, and active/disabled status, create a new Teacher account with an initial password, edit full name or status, and reset a Teacher's password.
- [ ] Disabling a Teacher account invalidates or rejects active sessions for that Teacher and blocks subsequent logins.
- [ ] Admin can upload an `.xlsx` or `.csv` file of Teacher accounts, preview parsed rows with validation errors highlighted (such as duplicate usernames or missing required fields), and submit valid rows in a single batch.
- [ ] Account creations, status changes, password resets, and bulk imports append audit records to `AuditLogs`.
- [ ] Vitest tests verify Admin authorization, duplicate-username rejection, password reset behavior, and bulk import validation through both `SheetStore` and `ApiClient` seams.
