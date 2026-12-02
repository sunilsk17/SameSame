# Development

## Requirements

- Node.js 22.12 or newer (`.nvmrc` says 22)
- For end-to-end tests: Chromium for Playwright (`npx playwright install chromium`; CI uses `--with-deps`)

```bash
npm install
npm run dev
```

The dev server has no Content-Security-Policy and no service worker (both would get in the way of hot reloading). Test those with a production build: `npm run build && npm start`.

## Commands

| Command | Use it when |
| --- | --- |
| `npm run dev` | Working on the UI |
| `npm test` / `npm run test:watch` | Working on the engine, readers, export, review model or CLI |
| `npm run build && npm run test:e2e` | Before pushing UI changes (the tests use the static export in `out/`) |
| `npm run check` | The full CI sequence locally |
| `npm run bench` | After any change to matching, blocking or scoring (`npm run bench -- 100000` for one size) |
| `npm run samples` then `npm run samples:check` | After changing generators or presets |
| `npm run cli -- a.csv b.xlsx` | Running the command-line tool from source |
| `npm run build:cli` | Bundling the CLI to `dist/samesame.mjs` |
| `npm run icons` | After changing the logo (`scripts/make-icons.mjs`) |
| `LIVE_URL=… npm run test:live` | Checking a deployed site (CI runs it after each GitHub Pages deploy) |

## Testing strategy

| Layer | Where | What it guarantees |
| --- | --- | --- |
| Normalisers | `src/lib/engine/__tests__/normalize.test.ts` | Amounts, dates, ID relations (`INV-0012` = `12`, emails never by digits), free text vs IDs |
| Similarity and assignment | `similarity.test.ts`, `assign.test.ts` | Edit distances, names inside narrations, Hungarian optimum, subset search |
| Scenarios | `match.test.ts`, `regressions.test.ts` | Every bucket, rules, warnings, fee learning, references in text, and every bug fixed so far |
| Properties | `match.test.ts` (fast-check) | Determinism, independence from row order, A/B symmetry, every row accounted for once, groups within tolerance |
| Accuracy | `accuracy.test.ts` | Precision and recall floors on generated data for every scenario (including a raw bank statement, bank reconciliation and settlement line items), plus a 20k speed guard |
| Derived columns, profiling | `derive.test.ts`, `profile.test.ts` | Net amounts from split columns; column kinds; no pairing on low-cardinality columns |
| Readers | `src/lib/io/__tests__/io.test.ts`, `io-legacy.test.ts` | Headers, delimiters, encodings, `.xlsx`; `.xls` and `.ods` cell by cell against xlrd; hand-built BIFF records; HTML and XML saved as `.xls`; damaged, truncated and refused files |
| Export | `io.test.ts` | Workbook structure, CSV layout, formula neutralising |
| Review model, recipes | `src/lib/__tests__/review.test.ts`, `recipes.test.ts` | Manual links, unmatch, bulk decisions, undo; recipe files round-trip and invalid ones are rejected |
| Worker client | `src/lib/worker/__tests__/client.test.ts` | Cancel and crash recovery with a fake worker |
| CLI | `src/cli/__tests__/cli.test.ts` | Same summary as the engine, reports, JSON, recipes, error messages and exit codes |
| End to end | `e2e/*.spec.ts` | Every sample in the browser equals the Node engine; no request has a body or leaves the origin; the CSP blocks outside connections; offline reload; legacy files; review workflow; recipes as files; cancel; accessibility (axe, light and dark); every task page; phones |

### Generated data with known answers

`src/lib/fixtures/generate.ts` creates seeded, realistic files, each with `truth` links: invoices and payments, invoices against a raw HDFC-style bank statement, a bank book against the bank, orders and payouts, orders and Amazon-style settlement lines, people lists and two versions of a sheet. They include case and suffix variations, typos, swapped and truncated names, references in many styles (`INV-1023`, `Inv 1023`, `NEFT/INV1023`, inside UPI and NEFT narrations, UTRs, IFSC codes, masked accounts), Indian amount formatting, mixed date formats, combined payments, instalments, batch deposits, refunds, bank charges and fees. `evaluate()` computes precision and recall.

When you change the engine:

1. Run `npm run bench` before and after.
2. Do not merge a change that lowers precision. Recall can trade off only with the numbers and a reason in the commit message.
3. If you add a capability, add a generator scenario and an accuracy test for it first.

### Legacy file fixtures

`src/lib/io/__tests__/fixtures/workbook.{xls,ods}` were written by LibreOffice from a workbook built with openpyxl, and `workbook.expected.json` is what xlrd reads from the `.xls`. To rebuild them (needs LibreOffice and Python):

```bash
python3 -m venv .venv && .venv/bin/pip install openpyxl xlrd
.venv/bin/python scripts/make-io-fixtures.py
```

## Adding a preset

1. Add the id to `PresetId` in `src/lib/engine/types.ts`.
2. Define it in `src/lib/engine/presets.ts`: labels, per-role limits, tolerances, required/bonusOnly flags, grouping, thresholds, and `matchSign` / `preferNetAmount` if money direction matters.
3. Add it to `PRESET_ORDER` if it should show in the picker.
4. Add a generator in `src/lib/fixtures/generate.ts`, sample files in `scripts/generate-samples.ts` and `src/lib/samples.ts`, and a case in `scripts/bench.ts`.
5. Add an accuracy case in `accuracy.test.ts`, and the preset to the sample loop at the top of `e2e/app.spec.ts`.

## Adding a file reader

Readers turn bytes into `{ name, rows: Cell[][] }` sheets; `parseFile` routes by content and `toWorkbook` does the rest (header detection, derived columns). A reader must terminate on any input (bound every loop by the input size), never evaluate content, and fail with an `UnsupportedFileError` that tells the user what to do. Add a damaged-file test with the reader.

## Adding a task (SEO) page

Add an entry to `TASKS` in `src/lib/tasks.ts`. The route `/[slug]/` is generated at build time, with FAQ structured data, related links and the tool locked to the task's preset. Write it for the person searching: say what the page does and how; don't stuff keywords. Each entry needs a slug that matches the query people type, a specific title, one paragraph that explains the hard case, three or four steps and honest FAQ answers.

## Conventions

- The engine stays pure: no DOM, no `Date.now()` in decisions, no randomness. Every sort ends with row indexes.
- Money is integer minor units; dates are integer day numbers.
- User-facing text explains in plain words (`amount differs by 0.40`, `date +3 days`), never scores alone.
- Nothing may send file contents over the network. The CSP and the end-to-end privacy tests enforce this.
- UI components that touch the worker are client components; pages stay server components for static HTML.
