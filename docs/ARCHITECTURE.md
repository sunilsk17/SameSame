# Architecture

SameSame is a static web app. The whole product (parsing, matching, export) runs in the user's browser. The only things fetched from the host are the app's own code and, if the user asks for them, the sample files.

```mermaid
flowchart LR
  subgraph Browser tab
    UI[React UI<br/>Reconciler] -- File bytes (transfer) --> W
    subgraph W[Web Worker]
      P[parse.ts<br/>Papa Parse / read-excel-file] --> T[(Tables A, B)]
      T --> PR[profile.ts<br/>column kinds + pair suggestions]
      T --> M[match.ts<br/>runMatch]
    end
    M -- MatchResult --> UI
    UI --> X[export.ts<br/>write-excel-file → .xlsx Blob]
    UI <--> LS[(localStorage<br/>recipes: settings only)]
  end
  CDN[(Static host)] -- HTML/JS/CSS, samples --> UI
```

## Modules

| Path | Responsibility |
| --- | --- |
| `src/lib/engine/types.ts` | Shared contracts: `Table`, `ColumnPair`, `MatchConfig`, `MatchResult`, buckets |
| `src/lib/engine/normalize.ts` | Parse amounts, dates, keys and text into comparable forms |
| `src/lib/engine/similarity.ts` | Banded Levenshtein, optimal-string-alignment distance, token-sort/token-set ratios, bigram Dice |
| `src/lib/engine/profile.ts` | Infer column kinds, suggest column pairs per preset |
| `src/lib/engine/presets.ts` | Defaults per task: tolerances, required fields, grouping, thresholds |
| `src/lib/engine/match.ts` | Blocking, scoring, assignment, fee learning, grouping, explanations |
| `src/lib/engine/assign.ts` | One-to-one assignment (Hungarian for small clusters, greedy for large) |
| `src/lib/engine/subsetSum.ts` | Meet-in-the-middle and two-pointer searches for rows that add up |
| `src/lib/io/parse.ts` | CSV/TSV (encoding + delimiter detection), XLSX (all sheets), header-row detection |
| `src/lib/io/export.ts` | Workbook with a summary tab and one tab per bucket; review decisions applied |
| `src/lib/worker/*` | Worker host and a promise-based client with progress events |

The engine has no DOM dependencies, so the same code runs in the browser worker, in Vitest and in the benchmark scripts.

## Data model

A `Table` is `{ name, columns: string[], rows: Cell[][] }`, where `Cell` is `string | number | boolean | Date | null`. CSV cells are strings. XLSX cells keep their types: numbers, `Date`s for date-formatted cells, and booleans.

A `MatchConfig` holds:

- `pairs`: each `ColumnPair` links an A column to a B column with a role:
  - `key`: IDs
  - `amount`
  - `date`
  - `text`: names
  - `compare`: reported, not scored

  A pair can also carry a tolerance, a weight, `required`, `bonusOnly` and a `dateOrder`.
- `groups`: which side's rows may be summed, and the largest group size.
- `rules`: `stripPrefix` and `ignoreIfContains`.
- `matchThreshold` and `reviewThreshold`.

## Normalisation

| Kind | Rules |
| --- | --- |
| Amount | Converted to integer minor units (cents/paise).<br>Accepts `1,234.56`, Indian grouping `1,23,456.78`, decimal comma `1.234,56`, `(1,234.00)`, trailing minus, `500/-`, `Dr`/`Cr` suffixes, currency symbols and codes.<br>Anything with letters left over (e.g. `INV-123`) is not an amount. |
| Date | Converted to a day number (days since 1970-01-01, UTC).<br>Accepts ISO dates, `dd/mm/yyyy` or `mm/dd/yyyy` (order inferred per column from unambiguous values; default day-first), month names, `yyyymmdd`, Excel serials and `Date` objects. `Date`s are rounded to the nearest midnight, so IST-midnight values stored as 18:30Z land on the right day. |
| Key | Uppercase alphanumerics (`inv-0012` → `INV0012`).<br>A digits-only form without leading zeros (`12`) is "close" evidence when it has 3+ digits.<br>The last 10 digits match phone numbers with country codes. |
| Text | NFKD, accents stripped, lowercase, punctuation to spaces, `M/s` removed.<br>Tokens exclude legal suffixes and honorifics (`pvt`, `ltd`, `llp`, `inc`, `mr`, `shri`…). |

## The matching algorithm (`runMatch`)

1. **Prepare.** Each pair's columns are normalised once into typed arrays. Rules are applied. Fully empty rows and rows matched by `ignoreIfContains` are excluded and counted as ignored.

2. **Index file B** (blocking):
   - Keys: maps from normalised key, digits and the last 10 digits to row lists.
   - Amounts: B rows sorted by absolute amount.
   - Text: a `TextIndex` over B. It has postings for tokens (`t:`), 3-char token prefixes (`p:`), 2-char prefixes (`s:`, skipped when common) and sorted token pairs (`q:`). It also has an exact map on the sorted-token form.

3. **Candidates per A row.**
   - **Keys first.** If any key matches exactly, other blocking is skipped for that row.
   - **Amounts otherwise.** The nearest amounts inside the tolerance window (up to 40), filtered by the date window.
   - **Text.** Identical names first. Otherwise rows sharing rare words or prefixes, shortlisted by weighted key count (up to 300), re-ranked by bigram Dice and cut to 30.
   - **Brute force** only when nothing but dates is paired and A × B ≤ 4M.

4. **Score each candidate.** Each paired field gives a component in 0..1, or "missing" when either side is empty:
   - key: equal = 1; same digits = 0.92; different = 0 (ignored when `bonusOnly`)
   - amount: equal = 1; within tolerance = 0.95 → 0.70 as the gap grows; outside = 0
   - date: same day = 1; within window = 0.95 → 0.60; outside = 0
   - text: identical = 1; at or above the threshold maps to 0.75..1; below = similarity × 0.6

   The score is the weighted mean of the present components. Default weights: key 4, amount 3, date 1.5, text 2.5.

   A `required` component that is 0 rejects the pair outright. An amount or date on its own (when more pairs are configured) is multiplied by 0.85. An equal key lifts the score to at least 0.90; a same-digits key to at least 0.84.

   Text similarity is the best of three measures:
   - an edit-distance ratio on the normalised string
   - the same ratio on sorted tokens
   - a token-set ratio × 0.95 (only when 2+ tokens are shared)

   Edit distance is optimal string alignment, so a transposition counts as one edit. Jaro–Winkler was rejected because its prefix bonus merges "Anita Shah" and "Anil Shah".

5. **Phase 1a: anchored matches.** Edges at or above `matchThreshold` that rest on key evidence are assigned one-to-one first.

6. **Fee learning.** For each amount pair with a % tolerance, take the B/A amount ratios of the anchored pairs.
   - **Condition:** at least 8 pairs, their 10th–90th percentile spread is within 1%, and the median is at least 0.2% away from 1.
   - **What changes:** the median becomes the pair's ratio. The leftover % tolerance tightens to max(0.5%, 2 × spread). Remaining edges are re-scored, already-matched rows get refreshed explanations, and unmatched A rows search again with amount windows centred on `amount × ratio`.

7. **Phase 1b.** The remaining strong edges are assigned one-to-one.

8. **Phase 2: grouping.** When `groups` is set and an amount pair exists, each unmatched target row looks for 2..maxSize unmatched rows on the group side whose (fee-adjusted) amounts add up to it.
   - **Tolerance:** max(absolute tolerance, min(%, 0.5%)), since sums hit wide windows by chance.
   - **Candidate pool:** rows sharing the target's reference come first. Then come similar names from a name index (or the date window when no name column is paired), filtered by sign, size, date window and name similarity.
   - **Search:** meet-in-the-middle over the 24 best-ranked pool rows. If that finds nothing and the pool is larger, a two-pointer search over all pairs (and triples for pools ≤ 150).
   - **Preference:** smallest difference, then fewest rows, then closest dates.

9. **Phase 3: review.** Remaining edges between `reviewThreshold` and `matchThreshold` are assigned one-to-one into Needs review.

10. **Leftovers** go to Only in A / Only in B, with the best rejected score as a hint.

11. **Differences.** Matched rows go to "matched with differences" when a paired value genuinely differs. Expected variation is not a difference:
    - a payment dated after its invoice, inside the date window
    - `Pvt Ltd` vs `Private Limited`
    - `INV-1057` vs `1057`
    - a value missing on one side
    - a fee explained by the learned ratio

### One-to-one assignment

Candidate edges are split into connected components with union-find.

| Component | Method |
| --- | --- |
| Single edge, or a star | Take the best edge |
| Both sides ≤ 40 rows | Hungarian method maximising total score. Missing edges cost 2, so it also maximises the number of pairs; a 1e-9 × rank term makes the optimum unique. |
| Larger | Greedy by (score desc, tie-break asc, a, b) |

The tie-break is the sum of amount gap, date gap and text dissimilarity.

### Determinism

Every sort has a total order ending in row indexes. There is no randomness and no time dependence in decisions, so the same files and config always give the same result. A property-based test checks that shuffling rows or swapping A and B does not change the pairs. The export includes a SHA-256 fingerprint of both tables plus the config.

## Performance notes

Costs scale with candidate counts rather than A × B:

| What | Bound |
| --- | --- |
| Rows with an exact key | Constant work |
| Amount windows | Up to 40 candidates, at most 5,000 scanned |
| Text shortlists | 300 rows re-ranked to 30 |
| Grouping | Scans at most 1,500 rows per target without a name index, or 150 name hits with one, caching similarity per distinct name |

The slowest preset is payments↔invoices with grouping on both sides: about 8 s at 20,000 × 18,000 rows.

Browser memory is the practical ceiling. A worker holding two 100k-row tables is fine on a laptop. Files of hundreds of MB are better served by the planned DuckDB-WASM or desktop path (see ROADMAP).

## Why not DuckDB-WASM in the MVP?

The original plan used DuckDB-WASM for blocking. The pure TypeScript engine was enough for the MVP:

- It is faster to ship and test, with the same code in Node tests and the browser.
- It adds no ~7 MB WASM download.
- It needs no cross-origin isolation headers, so the site can be served from any static host, including GitHub Pages.

DuckDB remains the plan for files beyond what in-memory JS arrays handle comfortably.
