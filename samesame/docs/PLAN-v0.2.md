# Plan: SameSame v0.2 ("ready for other people")

Written 4 November 2026, before any v0.2 code. It records what was reviewed, what was found, what will be built and in what order, and how each item is tested. The status column is updated as the work lands; [CHANGELOG.md](../CHANGELOG.md) has the final list.

## 1. Starting point (v0.1.0)

Measured on this branch before any change:

| Check | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm test` | 86 / 86 pass |
| `npm run build` | 14 static pages |
| `npx playwright test` | 29 / 29 pass |
| `npm run bench` (20k rows) | payments-invoices 13.8 s; pair precision 99.9%, recall 99.8%; group precision 99.5%, recall 98.4% |

The codebase was already careful: a pure, deterministic engine, property tests and a privacy end-to-end test. The gaps are in **real-world files**, **real-world workflow** and **robustness**, not in the core idea.

## 2. What the review found

### Bugs (reproduced with scripts before planning)

| # | Bug | Reproduction | Impact |
| --- | --- | --- | --- |
| B1 | Different emails that share a digit run are matched as "same number". | `john1234@gmail.com` vs `mary1234@yahoo.com` in the names preset → matched, reason "Email same number · Name 0% similar". | Wrong matches in people lists. |
| B2 | Different document types with the same number are matched. | `PO-5521` vs `GRN-5521` → matched. | Wrong matches between ID schemes. |
| B3 | Grouping crashes on large files. | 300,000-row file with grouping → `RangeError: Maximum call stack size exceeded` (`Math.max(...rows)`). | The tool fails exactly where it should shine. |
| B4 | A name compared against a bank narration is always reported as a difference. | Invoice customer "Acme Traders Pvt Ltd" vs narration "NEFT CR-…-ACME TRADERS PVT LTD-INV1023" → every bank match is "matched with differences". | Real differences are buried. |
| B5 | A "must agree" (required) amount that is empty on one side does not block a match. | A withdrawal row with an empty Deposit column can still match an invoice on name and date. | False matches against bank statements. |
| B6 | `.ods` files are sent to the `.xlsx` reader. | Any `.ods` → cryptic zip/XML error instead of a result or a helpful message. | Confusing failure. |
| B7 | If the worker dies (out of memory), every later call hangs forever. | `worker.onerror` rejects pending calls but never restarts the worker. | The page silently stops working. |

### Gaps against how people actually reconcile

From the research in [RESEARCH.md](RESEARCH.md#november-2026-update):

1. **Legacy `.xls` is everywhere.** Tally exports and many bank statement downloads are `.xls`. Some of those are real BIFF8 workbooks; many are HTML tables or tab-separated text with an `.xls` name. v0.1 rejects all of them.
2. **Bank statements split money into two columns** (`Withdrawal Amt.` / `Deposit Amt.`, `Debit` / `Credit`, `Paid out` / `Paid in`). Ledgers do the same. There is no signed amount to match on.
3. **References hide inside narrations.** Bank lines look like `UPI/612345678901/BRIGHT FOODS/okaxis/INV 1024`. Every serious reconciliation tool (Oracle, Dynamics 365, Odoo, Tally auto-BRS) matches on references found in the statement text. v0.1 only compares whole cells.
4. **Bank reconciliation (BRS) is missing as a task**, although it is the most common reconciliation an accountant does every month: books (cash book / bank ledger) against the bank statement, with cheques that clear days later and batch deposits.
5. **Line-item reports.** Amazon settlement reports have several rows per `order-id` (price, commission, fees); Razorpay and Stripe itemised reports list payments, refunds and adjustments. These must be summed per order before they can be compared with an order list.
6. **No manual match or unmatch.** Every reconciliation product lets the user pair leftovers by hand and undo a wrong automatic match. v0.1 only allows accept/reject in review.
7. **Reviewing hundreds of rows one by one** (no "accept all above 90%"), and no search inside results.
8. **Only an Excel export.** Competitors also export CSV, which feeds other tools.
9. **Sharing settings needs accounts** in v0.1's roadmap. A recipe file that can be exported and imported covers most of that need without a server.
10. **No hard privacy guarantee.** The privacy promise is backed by an end-to-end test, but the browser does not enforce it. A Content-Security-Policy with `connect-src 'self'` makes uploading impossible, even for a future bug or dependency.
11. **Offline only while the tab stays open.** A service worker makes the site load and work with no connection, and makes it installable.
12. **No way to run it outside the browser.** A command-line tool lets developers and scheduled jobs reconcile files with the same engine.
13. **No user guide.** The docs explain the code, not how to use the product.

## 3. What will be built, in order

Each item lists its tests. Engine items also need `npm run bench` before and after: precision must not drop (see CONTRIBUTING.md).

### Phase A: engine correctness

| Item | Change | Tests | Status |
| --- | --- | --- | --- |
| A1 (B1, B2) | Digits-only key evidence only when the letter parts are compatible (one side has none, or one contains the other). Emails never use digit evidence. The phone rule only applies to phone-shaped values. Incompatible prefixes with the same number become weak evidence that goes to review, not a match. | Unit tests for each case; property tests stay green; bench. | planned |
| A2 (B3) | Remove argument spreading over row arrays. | 300k-row grouping test. | planned |
| A3 (B4) | A text value whose words are all contained in the other value (name inside a narration) is not a difference. | Scenario test. | planned |
| A4 (B5) | A required pair with a value missing on one side cannot match; the leftover row says which value is missing. | Scenario test; property tests. | planned |

### Phase B: the files people actually have

| Item | Change | Tests | Status |
| --- | --- | --- | --- |
| B1 | `.xls` (BIFF8) reader written in-house: an OLE2 compound-file reader plus a BIFF8 record parser (shared strings with CONTINUE records, numbers, RK/MULRK, formulas with cached results, booleans, dates via number formats, several sheets). | Files generated by LibreOffice from known data; compared cell by cell. | planned |
| B2 | "Fake" `.xls`: HTML tables and tab-separated text detected by content and parsed. | Unit tests with real-world-shaped samples. | planned |
| B3 (B6) | `.ods` reader using `fflate` + `saxen` (already in the dependency tree via read-excel-file). | LibreOffice-generated `.ods`. | planned |
| B4 | File-size guard with a clear message above the limit and a warning for large files. | Unit + e2e. | planned |

Why not SheetJS: the npm registry only carries `xlsx@0.18.5`, which is affected by CVE-2023-30533 (prototype pollution when reading crafted files) and CVE-2024-22363 (ReDoS). Fixed builds are only on SheetJS's own CDN, which this build environment cannot reach, and shipping a known-vulnerable parser for untrusted files is not acceptable. See [DECISIONS.md](DECISIONS.md).

### Phase C: matching features for real reports

| Item | Change | Tests | Status |
| --- | --- | --- | --- |
| C1 | Derived signed amount for split money columns (`Deposit − Withdrawal`, `Credit − Debit`, `Paid in − Paid out`, `Receipts − Payments`), added at load time as a visible column. | Unit tests per header style; profile picks it. | planned |
| C2 | Reference found inside text: a key pair can match when one side's ID (`INV-1023`) appears as a token in the other side's text (`UPI/…/INV 1023`). Guarded against amounts, dates and short numbers. Suggested automatically when IDs from one file appear inside a text column of the other. | Generator scenario with noisy narrations; unit tests for false-positive guards; bench. | planned |
| C3 | Sum rows by key before matching ("combine rows with the same Order ID"), for line-item settlement reports. Suggested when one file repeats a key the other file has once. | Scenario tests; result rows map back to every original row. | planned |
| C4 | Sign relation learned from confident matches, so grouping works when one file records money in as negative (books "Debit" vs bank "Credit"). | Scenario test. | planned |
| C5 | New **Bank reconciliation** preset, sample files and task page. | Accuracy test on a generated books ↔ bank fixture; e2e sample run. | planned |
| C6 | New rule: ignore rows where a column is empty. | Unit test. | planned |

### Phase D: workflow

| Item | Change | Tests | Status |
| --- | --- | --- | --- |
| D1 (B7) | Worker crash recovery (restart, reload the files, clear message) and a Cancel button for long runs. | Unit test of the client with a fake worker; e2e cancel. | planned |
| D2 | Manual match (select rows from "Only in A" and "Only in B") and unmatch (any matched or grouped row), with an explanation computed by the engine and Undo. Edits flow into counts and exports. | Unit tests for the edit model; e2e manual match, unmatch, undo, export. | planned |
| D3 | Bulk review: accept all pairs at or above a confidence, reject the rest. | e2e. | planned |
| D4 | Search within results. | e2e. | planned |
| D5 | CSV export (one file, one row per line, with the result bucket). | Unit + e2e. | planned |
| D6 | Recipe export and import as a `.json` file. | Unit + e2e. | planned |
| D7 | Start over button. | e2e. | planned |

### Phase E: trust and reach

| Item | Change | Tests | Status |
| --- | --- | --- | --- |
| E1 | Content-Security-Policy meta tag on every page with `connect-src 'self'`. | e2e: policy present; a cross-origin `fetch` from the page is blocked. | planned |
| E2 | Web app manifest and service worker that precaches the static export. | e2e: reload while offline still works. | planned |
| E3 | Accessibility pass with axe-core on every page type; fix violations. | e2e axe checks. | planned |
| E4 | Command-line tool: `samesame a.csv b.xlsx --preset … --out report.xlsx`, bundled to a single Node file. | Unit tests that run the CLI on the samples. | planned |

### Phase F: docs and release

| Item | Change | Status |
| --- | --- | --- |
| F1 | User guide (`docs/USER-GUIDE.md`) for people using the site. | planned |
| F2 | Update README, ARCHITECTURE, DEVELOPMENT, DEPLOYMENT, ROADMAP, RESEARCH; add DECISIONS and CHANGELOG. | planned |
| F3 | Version 0.2.0 for the package and the engine (results change, so exports must say so). | planned |
| F4 | Full check (`npm run check`), benchmark before/after recorded in the README. | planned |

## 4. Out of scope for v0.2 (needs the owner's accounts or decisions)

- Deploying the site and choosing a domain. The repository is private, so GitHub Pages needs a paid plan; Vercel, Cloudflare Pages or Netlify work for free (see DEPLOYMENT.md).
- Publishing the CLI to npm, and the licence for the code.
- Accounts, billing and analytics.
- PDF bank statements (a separate, large problem: table extraction from PDFs).
