# Changelog

All notable changes to SameSame. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/). The engine version is written into every exported report, so results can be traced to the code that produced them.

## [0.2.0] - 2026-12-02

### Added

- **Bank reconciliation** task: books (cash book or bank ledger) against the bank statement, with sample files and a task page.
- **Legacy and mislabelled files:** Excel 97–2003 `.xls` (BIFF8 and BIFF5), OpenDocument `.ods`, and HTML tables or XML Spreadsheet 2003 saved with an `.xls` name. The file card says what a file really was. PDFs, `.numbers` and `.xlsb` get a clear message.
- **References inside text:** an ID quoted in a bank narration (`UPI/…/INV 1024`) counts as evidence, and is suggested automatically when one file's IDs appear in the other's text.
- **Net amount** column added automatically when money is split into Debit/Credit, Withdrawal/Deposit or Paid in/out columns.
- **Direction-aware amounts:** the engine learns whether the two files record money in with the same or opposite signs, and can refuse to pair a receipt with a payment of the same amount.
- **Batch deposits:** groups whose rows belong to different parties, searched one day-cluster at a time.
- **Line-item reports:** rows sharing an ID (an Amazon settlement's price, commission and fee lines) are added up before matching.
- **Review workflow:** match leftover rows by hand, unmatch any pair, undo every change, accept all pairs above a confidence, search within results.
- **CSV export**, and both downloads reflect the result as you left it.
- **Recipe files** to share settings with colleagues; imports are validated field by field.
- **Cancel** for long runs, and recovery with a clear message if the engine stops.
- **Start over**, a rule to ignore rows with an empty cell, and a "settings changed" note instead of silently discarding results.
- **Content-Security-Policy** on every page: the browser refuses connections to other origins.
- **Works offline and installs as an app** (web app manifest and a service worker).
- **Command-line tool** (`npm run cli`, `npm run build:cli`) with Excel, CSV and JSON output.
- Accessibility checks (axe-core, WCAG 2.1 AA) in light and dark mode.
- Open-source project files: licence (MIT), contributing guide, security policy, code of conduct, issue forms, Dependabot.

### Changed

- The project lives at the repository root; CI runs with read-only permissions, deploys to GitHub Pages from `main` and then tests the live site.
- Faster matching: banded edit distance, leaner text index, fewer re-ranked candidates. Payments ↔ invoices at 20,000 rows went from 13.7 s to 4.6 s on the benchmark machine, with equal or better accuracy.
- Names inside long descriptions are compared word run by word run, so bank typos and truncation are forgiven, and are no longer reported as differences.
- Light-mode status colours are slightly darker to meet WCAG AA contrast.
- Toolchain: TypeScript 7 (about eight times faster type checking in the build), Playwright 1.65, and current major versions of the GitHub Actions used in CI. Dependabot keeps them current.

### Fixed

- Different emails that share digits (`john1234@…`, `mary1234@…`) were matched as the same.
- The same number under incompatible prefixes (`PO-5521`, `GRN-5521`) was matched; it now goes to review.
- `INV-0012` did not match `12`, although documented to.
- Grouping crashed on files of about 300,000 rows (call stack overflow).
- A required amount that was empty on one side did not prevent a match; leftovers now say which value is empty.
- A row with its own order ID and no counterpart could be "explained" as a sum of unrelated rows.
- Phone numbers with a country code were reported as differences.

## [0.1.0] - 2026-11-04

First version: five tasks (payments ↔ invoices, payouts ↔ orders, missing rows, lists of people, two versions), CSV/TSV/XLSX reading with header detection, fee learning, grouped matching, review of uncertain pairs, Excel export with an input fingerprint, recipes in the browser, landing and task pages, and unit, property-based, accuracy and end-to-end tests.

[0.2.0]: https://github.com/sunilsk17/SameSame/compare/3082d13...v0.2.0
[0.1.0]: https://github.com/sunilsk17/SameSame/tree/3082d139ec7422297b39f49076bd7a797f88eb0b
