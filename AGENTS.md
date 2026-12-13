# AGENTS.md

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the default five canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context (`CONTEXT.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

## GAS Deployment

Whenever `gas/` or `shared/` backend code is modified and verified (tests + build pass), automatically build, push, and redeploy the live Google Apps Script Web App without waiting to be asked:

- Script ID (`gas/.clasp.json`): `1TnjaA_lKY6c10hbxdint80np9JjoUocDCM7AWFUy1P_gdg5finwy_cow`
- Live Web App Deployment ID (keep URL unchanged): `AKfycbz4fydxWyeQcnV_Qq0eoVd5od8_zK3qUzqxcD2pldA4i0CyPcDC2Ta2FL5tH_5EZ9gbxA`
- Command:
  ```bash
  npm run build:gas && (cd gas && clasp push -f && clasp deploy -i AKfycbz4fydxWyeQcnV_Qq0eoVd5od8_zK3qUzqxcD2pldA4i0CyPcDC2Ta2FL5tH_5EZ9gbxA -d "<short summary>")
  ```
- Expected `clasp` account: `rruedu@ratrard.ac.th`. If `clasp` returns a permission error, report it instead of bypassing.

## Git Commit & Push

Whenever code or documentation changes are completed and verified (`npm test` and `npm run build` pass), automatically stage, commit with a clear conventional commit message, and push to `origin main` (which also triggers GitHub Actions deployment to GitHub Pages) without waiting to be asked. Never commit secrets or `.scratch/` temporary files unless explicitly requested.
