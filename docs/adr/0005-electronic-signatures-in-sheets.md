# Store Electronic Signatures in a Dedicated TeacherSignatures Tab and Authenticated Settings Endpoint

- **Status**: accepted

We chose to store client-resized Electronic Signature Data URLs (within Google Sheets' 50,000-character cell limit) for teachers in a lazy-created `TeacherSignatures` tab keyed by `user_id` (rather than adding a column to the existing `Users` tab) and for the School Director in the `Settings` tab, exposed only through authenticated API endpoints (never on the public `getSchoolProfile` login payload). Keeping teacher signatures out of `Users` avoids schema migration on live workbooks and prevents bloating every login/session read, while allowing any authenticated Teacher or Admin to select homeroom advisors and print Student Score Reports with school-side electronic signatures without maintaining a separate homeroom-mapping table.
