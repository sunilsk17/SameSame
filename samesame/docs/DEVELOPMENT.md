# Development

## Requirements

- Node.js 22.12 or newer (`.nvmrc` says 22)
- For end-to-end tests: Chromium for Playwright (`npx playwright install chromium`; CI uses `--with-deps`)

```bash
cd samesame
npm install
npm run dev
```

## Commands

| Command | Use it when |
| --- | --- |
| `npm run dev` | Working on the UI |
| `npm test` / `npm run test:watch` | Working on the engine, parsing or export |
| `npm run build && npm run test:e2e` | Before pushing UI changes |
| `npm run check` | The full CI sequence locally |
| `npm run bench` | After any change to matching, blocking or scoring |
| `npm run samples` then `npm run samples:check` | After changing generators or presets |

## Testing strategy

| Layer | Where | What it guarantees |
| --- | --- | --- |
| Normalisers | `src/lib/engine/__tests__/normalize.test.ts` | Amount, date, key and text parsing on real-world formats |
| Similarity and assignment | `similarity.test.ts`, `assign.test.ts` | Edit distances, Hungarian optimum, subset search |
| Scenarios | `match.test.ts` | Hand-written cases for every bucket, rules, warnings, fee learning |
| Properties | `match.test.ts` (fast-check) | Determinism, independence from row order, A/B symmetry, every row accounted for once, groups within tolerance |
| Accuracy | `accuracy.test.ts` | Precision and recall thresholds on 2,000-row generated data with known answers, plus a 20k speed guard |
| Profiling | `profile.test.ts` | Column-kind detection, no pairing on low-cardinality columns |
| IO | `src/lib/io/__tests__/io.test.ts` | Header detection, delimiters, encodings, multi-sheet XLSX, export structure |
| End to end | `e2e/app.spec.ts`, `e2e/mobile.spec.ts` | Every preset's sample matches the Node engine; no request carries file contents; offline use; export; review; recipes; every task page; no horizontal scroll on phones |

### Generated data with known answers

`src/lib/fixtures/generate.ts` creates seeded, realistic files. They include uppercase and suffix variations, typos, swapped names, missing or variant references (`INV-1023`, `Inv 1023`, `1023`, `NEFT/INV1023`, UTRs), Indian amount formatting, different date formats per file, combined payments, instalments, rounding short-pays, unsettled orders and fees. Each generator returns `truth` links, and `evaluate()` computes precision and recall per bucket.

When you change the engine:

1. Run `npm run bench` before and after.
2. Do not merge a change that lowers precision. Recall can trade off only with a reason written in the commit message.
3. If you add a capability, add a generator scenario for it first.

## Adding a preset

1. Add the id to `PresetId` in `src/lib/engine/types.ts`.
2. Define it in `src/lib/engine/presets.ts`: labels, per-role limits, tolerances, required/bonusOnly flags, grouping and thresholds.
3. Add it to `PRESET_ORDER` if it should show in the picker.
4. Add sample files in `scripts/generate-samples.ts` and `src/lib/samples.ts`.
5. Add an accuracy case in `accuracy.test.ts`, and add the preset to the sample loop at the top of `e2e/app.spec.ts`.

## Adding a task (SEO) page

Add an entry to `TASKS` in `src/lib/tasks.ts`. The route `/[slug]/` is generated at build time, with FAQ structured data, related links and the tool locked to the task's preset. Write it for the person searching. Say what the page does and how; don't stuff keywords. Each entry needs:

- a slug that matches the query people type
- a specific title
- one paragraph that explains the hard case
- three or four steps
- honest FAQ answers

## Conventions

- The engine stays pure: no DOM, no `Date.now()` in decisions, no randomness. Every sort ends with row indexes.
- Money is integer minor units; dates are integer day numbers.
- User-facing text explains in plain words (`amount differs by 0.40`, `date +3 days`), never scores alone.
- Nothing may send file contents over the network. The e2e privacy test enforces this.
- Keep UI components client-only where they touch the worker; keep pages server components for static HTML.
