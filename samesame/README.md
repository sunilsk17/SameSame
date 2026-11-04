# SameSame

**Two spreadsheets in. Every match, gap and mismatch out. Nothing uploaded.**

SameSame reconciles two Excel or CSV files in the browser: payments against invoices, gateway payouts against orders, two lists of people, two versions of the same sheet. It handles the cases VLOOKUP can't: one payment covering several invoices, instalments, fees, typos in names and missing references. Every result comes with a plain-English reason.

All parsing and matching runs in a Web Worker in the user's tab. There is no backend, and the site is a static export that can be hosted anywhere.

## What it does

| Task (preset) | Typical files | What is special |
| --- | --- | --- |
| Match payments to invoices | invoice list ↔ bank or gateway export | references when present, otherwise amount + date + fuzzy payer name; finds one payment for several invoices and instalments |
| Reconcile payouts with orders | orders ↔ Stripe/Razorpay/marketplace settlement | learns the fee ratio (e.g. 97.64%) from rows matched by order ID and applies it to the rest |
| Find missing rows | any two lists | IDs compared after removing case, spaces, punctuation and prefixes (`INV-0012` = `12`) |
| Match two lists of people | registrations ↔ payments | typo- and word-order-tolerant names; email or phone equality is decisive |
| Compare two versions | last month's sheet ↔ this month's | lines rows up by ID, lists every changed cell, added and removed rows |

Results land in six buckets (matched, matched with differences, grouped, needs review, only in A, only in B). Uncertain pairs can be accepted or rejected with the keyboard, the whole result exports to an Excel workbook (one tab per bucket plus a summary with a SHA-256 input fingerprint), and settings can be saved as a recipe for next month.

## Quick start

```bash
cd samesame
npm install
npm run dev          # http://localhost:3000
```

Production build (static files in `out/`):

```bash
npm run build && npm start   # serves out/ on http://localhost:3000
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server |
| `npm run build` | Static export to `out/` |
| `npm start` | Serve `out/` locally (`scripts/serve.mjs`) |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest: unit, scenario, property-based and accuracy tests |
| `npm run test:e2e` | Playwright against `out/` (run `npm run build` first) |
| `npm run check` | Everything above, in CI order |
| `npm run bench` | Accuracy and speed on generated data (`npm run bench -- 100000` for one size) |
| `npm run samples` | Regenerate the sample files in `public/samples` |
| `npm run samples:check` | Run every preset on its sample files and print the summary |

## Accuracy and speed

Measured with `npm run bench` on generated data with known answers. The data includes typos, swapped names, missing references, rounding differences, split and combined payments, and fees. Timings are Node on a 4-core 2.1 GHz Xeon; browsers are similar.

| Preset | Rows per file | Time | 1:1 precision | 1:1 recall | Group precision | Group recall |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| payments-invoices | 20,000 | 8.1 s | 99.9% | 99.8% | 99.5% | 98.4% |
| payouts-orders | 20,000 | 0.8 s | 99.9% | 99.9% | – | – |
| names | 20,000 | 3.9 s | 99.7% | 99.4% | – | – |
| versions | 20,000 | 0.1 s | 100% | 100% | – | – |

The test suite enforces 1:1 precision ≥ 0.98, recall ≥ 0.95 and group precision ≥ 0.95 at 2,000 rows (`src/lib/engine/__tests__/accuracy.test.ts`). These are synthetic fixtures. Real files will differ, so collecting anonymised real pairs as golden tests is the top item in [docs/ROADMAP.md](docs/ROADMAP.md).

## Project layout

```
samesame/
├─ src/
│  ├─ app/                  # Next.js App Router pages (landing, /app, task pages, privacy)
│  ├─ components/           # Reconciler (main tool), FileDrop, PairsEditor, Results, LandingDemo
│  └─ lib/
│     ├─ engine/            # pure TypeScript matching engine (no DOM) + tests
│     ├─ io/                # CSV/XLSX parsing and Excel export + tests
│     ├─ worker/            # Web Worker host and promise client
│     ├─ fixtures/          # seeded data generators with ground truth, evaluation
│     ├─ tasks.ts           # SEO task pages content
│     ├─ samples.ts         # sample files per preset
│     └─ recipes.ts         # saved settings in localStorage
├─ e2e/                     # Playwright tests (desktop + mobile)
├─ scripts/                 # bench, sample generation, static server
├─ public/samples/          # demo files (CSV + one real .xlsx)
└─ docs/                    # architecture, development, deployment, roadmap, research
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): data flow and the matching algorithm in detail
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): setup, testing strategy, adding presets and task pages
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Vercel, Cloudflare Pages, Netlify, GitHub Pages
- [docs/ROADMAP.md](docs/ROADMAP.md): what is built, what is next (accounts, billing), validation plan
- [docs/RESEARCH.md](docs/RESEARCH.md): why this product, and the evidence behind it

## Privacy

- No server receives file contents.
- No cookies, accounts or analytics.
- Recipes store column names and settings in `localStorage`, never row data.
- An end-to-end test (`e2e/app.spec.ts`, "user files never leave the browser") fails if any request carries file contents.
- Another end-to-end test checks the app still works offline once the page has loaded.
