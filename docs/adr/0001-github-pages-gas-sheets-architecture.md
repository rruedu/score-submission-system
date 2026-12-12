# Host Frontend on GitHub Pages with Google Apps Script and Google Sheets Backend

- **Status**: accepted

We chose a Vite + TypeScript static frontend hosted on GitHub Pages talking to a Google Apps Script (GAS) Web App backed by Google Sheets, rather than a traditional server and relational database (e.g. Node/Postgres). This avoids server hosting costs and lets school staff inspect raw data directly in Google Sheets, while accepting GAS execution quotas, lack of multi-row ACID transactions, and CORS constraints (requests must avoid `OPTIONS` preflight).
