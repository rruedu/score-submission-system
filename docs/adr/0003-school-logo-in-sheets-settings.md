# Store Client-Resized School Logo Data URL in Google Sheets Settings Tab

- **Status**: accepted

We chose to resize and compress the uploaded school logo client-side (within Google Sheets' 50,000-character cell limit) and store it as a Data URL inside a `Settings` tab in the main Google Sheets workbook, rather than uploading image files to Google Drive via GAS. This avoids requesting additional Google Drive OAuth scopes from school admins, works immediately on the unauthenticated Login page, and renders reliably in browser `@media print` reports without cross-origin image issues.
