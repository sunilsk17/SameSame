# SameSame

[![CI](https://github.com/sunilsk17/SameSame/actions/workflows/ci.yml/badge.svg)](https://github.com/sunilsk17/SameSame/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Two spreadsheets in. Every match, gap and mismatch out. Nothing uploaded.**

SameSame reconciles two Excel or CSV files in your browser: payments against invoices, your books against the bank statement, gateway payouts against orders, two lists of people, or two versions of the same sheet. It handles the cases VLOOKUP can't: one payment for several invoices, batch deposits, fees, typos in names, references buried in bank narrations, and settlement reports with several lines per order. Every result comes with a plain-English reason.

Everything runs on your device. The site is a static export with no backend, the browser is told to refuse connections to any other server, and after the first visit it works with no internet connection at all.

**Try it: [sunilsk17.github.io/SameSame](https://sunilsk17.github.io/SameSame/)** (sample files included).

## What it does

| Task | Typical files | What is special |
| --- | --- | --- |
| **Match payments to invoices** | invoice list ↔ bank or gateway export | Invoice numbers found inside narrations (`UPI/…/INV 1024`), otherwise amount + date + fuzzy payer name; one payment for several invoices and instalments |
| **Reconcile books with the bank** | cash book or bank ledger ↔ bank statement | Debit/Credit columns combined, opposite sign conventions learned, cheques that clear days later, batch deposits of several cheques, never pairs a receipt with a refund |
| **Reconcile payouts with orders** | orders ↔ Stripe, Razorpay, PayPal, Amazon settlement | Learns the fee ratio (e.g. 97.64%) from rows matched by order ID; adds up settlement lines per order |
| **Find missing rows** | any two lists | IDs compared after removing case, spaces, punctuation and prefixes (`INV-0012` = `12`) |
| **Match two lists of people** | registrations ↔ payments | Typo- and word-order-tolerant names; email or phone equality is decisive |
| **Compare two versions** | last month's sheet ↔ this month's | Lines rows up by ID, lists every changed cell, added and removed rows |

Results land in six groups: matched, matched with differences, grouped (rows that add up), needs review, only in A, only in B. Then you can:

- accept or reject uncertain pairs one by one (keyboard: J/K, A, R) or all at once above a confidence;
- **match leftover rows by hand** (any number on each side, with both totals shown), **unmatch** anything, and **undo** every change;
- search any list, then download an **Excel workbook** (one tab per group, a summary with a SHA-256 input fingerprint) or a single **CSV**;
- save the setup as a **recipe** for next month, and share it with a colleague as a file.

It reads CSV and TSV, Excel `.xlsx` and legacy `.xls`, OpenDocument `.ods`, and the "Excel" downloads that are really HTML tables or XML. See the [user guide](docs/USER-GUIDE.md).

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

Production build (static files in `out/`, including the service worker):

```bash
npm run build
npm start            # serves out/ on http://localhost:3000
```

Any static host works: Vercel, Cloudflare Pages, Netlify, GitHub Pages. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Command line

The same engine runs on local files from a terminal, for scripts and scheduled jobs:

```bash
npm run cli -- invoices.xlsx bank-statement.xls --preset payments-invoices --out report.xlsx
```

`npm run build:cli` bundles it to `dist/samesame.mjs`, which needs only Node 22. Run `npm run cli -- --help` for every option (`--json`, `--recipe`, `--fail-on-unmatched`, sheets, CSV output).

## Accuracy and speed

Measured with `npm run bench` on generated data with known answers: typos, swapped and truncated names, missing or noisy references, Indian amount formatting, mixed date formats, split and combined payments, fees, batch deposits and refunds. Timings are Node 22 on a 4-core 2.1 GHz Xeon; browsers are similar.

| Scenario | Rows per file | Time | 1:1 precision | 1:1 recall | Group precision | Group recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Payments ↔ invoices | 20,000 | 4.6 s | 99.9% | 99.9% | 99.7% | 98.9% |
| Invoices ↔ raw bank statement | 20,000 | 10.7 s | 100% | 100% | 99.9% | 99.7% |
| Books ↔ bank (bank reconciliation) | 20,000 | 12.8 s | 100% | 99.9% | 98.4% | 90.4% |
| Payouts ↔ orders | 20,000 | 1.3 s | 99.9% | 99.9% | – | – |
| Lists of people | 20,000 | 4.4 s | 99.7% | 99.3% | – | – |
| Two versions | 20,000 | 0.2 s | 100% | 100% | – | – |

The bank reconciliation row is deliberately dense (about 230 book entries a day); at 2,000 rows every group is found. The test suite enforces precision and recall floors for every scenario (`src/lib/engine/__tests__/accuracy.test.ts`). These are synthetic files: real files will be harder, which is why golden tests from real, anonymised file pairs are the top item on the [roadmap](docs/ROADMAP.md).

## Privacy

- No server receives file contents, results or column names. The page's Content-Security-Policy (`connect-src 'self'`) makes the browser block any request to another origin, and an end-to-end test checks it.
- No cookies, accounts or analytics.
- Recipes store column names and settings in the browser's `localStorage`, never row data.
- The service worker caches the site's own files so it opens offline; it never stores your data.
- Another end-to-end test fails if any request during a run has a body or leaves the site's origin.

## Project layout

```
.
├─ src/
│  ├─ app/            Next.js pages: landing, /app, task pages, privacy, manifest, icons
│  ├─ components/     Reconciler (the tool), FileDrop, PairsEditor, Results, LandingDemo
│  ├─ cli/            command-line tool
│  └─ lib/
│     ├─ engine/      pure TypeScript matching engine (no DOM) and its tests
│     ├─ io/          readers (CSV, xlsx, xls, ods, HTML, XML), Excel and CSV export
│     ├─ worker/      Web Worker host and its client (cancel, crash recovery)
│     ├─ fixtures/    seeded data generators with known answers
│     ├─ review.ts    the user's changes to a result (decisions, manual links, undo)
│     └─ recipes.ts   saved settings and recipe files
├─ e2e/               Playwright tests: flows, privacy, offline, accessibility, phones
├─ scripts/           benchmark, sample and fixture generation, post-build service worker
├─ public/samples/    demo files for every task
└─ docs/              user guide, architecture, development, deployment, decisions, roadmap
```

## Documentation

- [User guide](docs/USER-GUIDE.md): every feature, file formats, troubleshooting
- [Architecture](docs/ARCHITECTURE.md): data flow and the matching algorithm in detail
- [Development](docs/DEVELOPMENT.md): setup, testing strategy, adding presets, task pages and readers
- [Deployment](docs/DEPLOYMENT.md): Vercel, Cloudflare Pages, Netlify, GitHub Pages
- [Decisions](docs/DECISIONS.md): why things are built the way they are
- [Roadmap](docs/ROADMAP.md) and [changelog](CHANGELOG.md)
- [Research](docs/RESEARCH.md): why this product, and the evidence behind it

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first: it lists the rules every change follows (nothing leaves the browser, the engine stays deterministic, precision never drops). Please never attach real financial files to issues.

## License

[MIT](LICENSE)
