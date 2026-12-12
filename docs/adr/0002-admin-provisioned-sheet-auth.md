# Admin-Provisioned Username/Password Auth in Google Sheets

- **Status**: accepted

Even though the backend runs on Google Apps Script, we chose admin-provisioned username/password authentication (hashed in Google Sheets) instead of Google Sign-In (OAuth2). This eliminates Google Cloud OAuth consent screen verification and school-domain restrictions on GitHub Pages, at the cost of requiring admins to create teacher accounts and handle password resets.
