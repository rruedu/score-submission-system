# UI Theme, School Profile Logo & SweetAlert2 Popups

Status: ready-for-agent

## What to build
- **Backend & Shared (`SheetStore` & `ApiClient` seams):**
  - Add `Settings` sheet tab (`key`, `value`, `updated_at`) to `SHEET_HEADERS` and lazily ensure it exists on `getSchoolProfile` / `updateSchoolProfile` so existing workbooks upgrade seamlessly without re-running `setupWorkbook`.
  - Public `getSchoolProfile()` returns `{ schoolName: string; logoDataUrl: string | null }`.
  - Admin-only `updateSchoolProfile({ token, schoolName, logoDataUrl })` validates `logoDataUrl` (null or valid `data:image/...` under 45,000 characters), persists in `Settings`, and logs `UPDATE_SCHOOL_SETTINGS` to `AuditLogs`.
- **Frontend School Profile & Placement:**
  - Add Admin view **"ตั้งค่าโรงเรียน"** (`SchoolSettingsView`) to upload an image, resize/compress client-side (max 256×256 px, <= 45,000 chars), preview, clear logo, and save.
  - Display School Profile (logo + school name) on `LoginPage`, `DashboardShell` topbar, and `ScoreReportView` print header (both Class Summary and Individual Slips).
- **SweetAlert2 Integration:**
  - Wrap `sweetalert2` in a clean `popup` helper (`showLoading`, `closeLoading`, `showSuccessToast`, `showErrorModal`, `confirmDialog`) styled with the purple-pink palette.
  - Show loading popup while async GAS actions are in flight, toast on success, modal on error, and confirm modal replacing `window.confirm` (including unsaved grid leave guard and period submission confirmation).
- **Purple-Pink UI Theme:**
  - Update CSS palette to a clean light-lavender surface with crisp white data cards and purple-pink accents (`#7c3aed` → `#db2777`), while keeping `@media print` crisp black-on-white for A4 tables and preserving full-color school logo on printed reports.
