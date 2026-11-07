# UAT Regression – Node.js upgrade (Website + Strapi)

Playwright suite + UAT-vs-PROD content-parity tool. PROD is only ever read (form POSTs are blocked, no write probes).

| Spec | PM item | Runs on |
|---|---|---|
| `01-smoke` | 1, 5, 6 – 22 pages, nav, footer, runtime/network errors, responsive | Chromium, Firefox, WebKit, iPad, Pixel 7, iPhone 14 |
| `02-contact-form` | 1 – validation (UAT+PROD), 1 real UAT submission, mocked double-submit | Chromium |
| `03-strapi-admin` | 2 – login, create/edit/publish/unpublish, media upload, logout (auto-cleanup) | Chromium, UAT only |
| `04-api-integration` | 3 – every CMS record rendered on its page, media resolves | Chromium |
| `05-security` | 4 – headers, CORS, unauth/forged-JWT access, RBAC audit, write probes (fake IDs, UAT), rate-limit | API |
| `06-performance` | 5 – TTFB/LCP/CLS/weight, UAT vs PROD, median of 3 | Chromium |

## Run (from repo root)
```bash
export STRAPI_EMAIL=... STRAPI_PASSWORD=...        # UAT Strapi admin – never commit
npx playwright test -c uat-regression/playwright.uat.config.js 01 02 04 06
npx playwright test -c uat-regression/playwright.uat.config.js 03 --project=chromium
npx playwright test -c uat-regression/playwright.uat.config.js 05 --project=chromium --workers=1   # last: trips login rate-limit
node uat-regression/content-compare/extract.js     # UAT vs PROD content + CMS dumps
python3 uat-regression/reporting/build_reports.py  # builds both Excel reports in reports/
```
Every check is appended to `reports/raw/execution-log.jsonl`. Delete `reports/raw` before a clean full run.
Curated defects live in `reporting/bugs.json`; verdict, observations and timeline are in `reporting/report_meta.json`.
