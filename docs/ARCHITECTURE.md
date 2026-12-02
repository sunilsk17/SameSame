# Architecture

SameSame is a static web app. The whole product (reading files, matching, review, export) runs in the user's browser. The host serves only the app's own files and, if the user asks for them, the sample files. The same engine and readers also run in Node for the command-line tool, the tests and the benchmark.

```mermaid
flowchart LR
  subgraph Tab[Browser tab]
    UI[React UI<br/>Reconciler] -- file bytes (transferred) --> W
    subgraph W[Web Worker]
      P[io/parse.ts<br/>CSV · xlsx · xls · ods · HTML · XML] --> D[engine/derive.ts<br/>net amount columns]
      D --> T[(Tables A, B)]
      T --> PR[engine/profile.ts<br/>column kinds, pair suggestions]
      T --> M[engine/match.ts<br/>runMatch]
    end
    M -- MatchResult --> R[review.ts<br/>decisions · unmatch · manual links · undo]
    R --> UI
    R --> X[io/export.ts<br/>.xlsx · .csv]
    UI <--> LS[(localStorage<br/>recipes: settings only)]
  end
  SW[Service worker<br/>cached site files] --- Tab
  Host[(Static host)] -- HTML/JS/CSS, samples --> SW
```

## Modules

| Path | Responsibility |
| --- | --- |
| `src/lib/engine/types.ts` | Shared contracts: `Table`, `ColumnPair`, `MatchConfig`, `MatchResult`, buckets |
| `src/lib/engine/normalize.ts` | Amounts, dates, IDs (`keyParts`, `keyRelation`), reference tokens in free text, text normalisation |
| `src/lib/engine/similarity.ts` | Banded Levenshtein and optimal-string-alignment distances, token-sort, token-set and word-window ratios, bigram Dice |
| `src/lib/engine/derive.ts` | Net amount column from split Debit/Credit-style columns |
| `src/lib/engine/profile.ts` | Column kinds, pair suggestions, IDs found in the other file's text |
| `src/lib/engine/config.ts` | Ready-to-run configuration for a preset, including whether to combine line items |
| `src/lib/engine/presets.ts` | Defaults per task: tolerances, required fields, grouping, thresholds, direction rules |
| `src/lib/engine/match.ts` | Blocking, scoring, assignment, sign and fee learning, grouping, combining rows, explanations, `explainLink` |
| `src/lib/engine/assign.ts` | One-to-one assignment (Hungarian for small clusters, greedy for large) |
| `src/lib/engine/subsetSum.ts` | Meet-in-the-middle and two-pointer searches for rows that add up |
| `src/lib/io/parse.ts` | Format detection by content, header-row detection, default sheet |
| `src/lib/io/cfb.ts`, `xls.ts` | OLE2 compound files and BIFF8/BIFF5 workbooks (legacy `.xls`) |
| `src/lib/io/ods.ts` | OpenDocument spreadsheets (fflate + saxen) |
| `src/lib/io/markup.ts` | HTML tables and XML Spreadsheet 2003 |
| `src/lib/io/export.ts` | Excel workbook (summary + one tab per bucket) and a single CSV |
| `src/lib/io/limits.ts` | File size warning and limit |
| `src/lib/review.ts` | The user's changes to a result, effective rows and undo history |
| `src/lib/recipes.ts` | Saved settings in `localStorage`, recipe files (validated on import) |
| `src/lib/worker/*` | Worker host; a promise client with progress, cancel and crash recovery |
| `src/lib/csp.ts` | The Content-Security-Policy every page carries |
| `src/cli/*` | Command-line tool |
| `scripts/postbuild.mjs` | Writes the service worker with the exact list of built files |

The engine has no DOM dependencies, so the same code runs in the browser worker, in Node (CLI, Vitest, benchmark) and nowhere needs a server.

## Reading files

`parseFile` decides the format from the bytes, not the name, because exports are often mislabelled:

| Content | Read by |
| --- | --- |
| OLE2 signature `D0 CF 11 E0` | `cfb.ts` + `xls.ts`: BIFF8 (Excel 97–2003) and BIFF5 (Excel 5/95) |
| zip whose first entry declares the OpenDocument spreadsheet type | `ods.ts` |
| any other zip | read-excel-file (`.xlsx`, `.xlsm`) |
| text starting with an XML declaration and the Excel 2003 namespace | `markup.ts` (XML Spreadsheet 2003) |
| text starting with HTML tags | `markup.ts` (every `<table>` becomes a sheet) |
| other text | Papa Parse with delimiter detection; UTF-8, UTF-16 (by BOM) or Windows-1252 |

PDFs, Apple Numbers, `.xlsb`, binary junk and password-protected workbooks are refused with a message that says what to do instead.

The `.xls` reader follows every sector chain with a bound, so a damaged or hostile file cannot loop. Shared strings that continue across `CONTINUE` records (switching between one-byte and UTF-16 characters) are handled. Numbers are dates when their cell format is a date format (built-in IDs or a custom format with day, month, year or time codes, excluding elapsed durations like `[h]:mm`). Formulas give their cached results.

After reading, each sheet goes through `rowsToTable` (the header is the first row about as wide as the data and made mostly of text labels; blank and duplicate headers are named) and `addDerivedColumns`. The default sheet is the visible sheet with the most rows.

### Derived net amount

When a table has a money-in and a money-out column (`Deposit` / `Withdrawal`, `Credit` / `Debit`, `Cr` / `Dr`, `Paid in` / `Paid out`, `Money in` / `Money out`, `Receipts` / `Payments`), both at least 90% amounts and filled together on at most 5% of rows, a column `Net amount (in − out)` is appended. It is an ordinary column: visible, exportable, listed in `table.derived`. Balance columns are never used.

## Data model

A `Table` is `{ name, columns, rows, derived? }`, where a cell is `string | number | boolean | Date | null`.

A `MatchConfig` holds:

- `pairs`: each `ColumnPair` links an A column to a B column with a role (`key`, `amount`, `date`, `text`, or `compare`, which is only reported). A pair can carry a tolerance, a weight, `required`, `bonusOnly`, `matchSign` and a `dateOrder`.
- `groups`: which side's rows may be summed, the largest group size, and `anyParty` (a group may span several parties, as in a batch deposit).
- `rules`: `stripPrefix`, `ignoreIfContains`, `ignoreIfEmpty`.
- `consolidate`: optionally, sum rows that share an ID on one side before matching.
- `matchThreshold` and `reviewThreshold`.

## Normalisation

| Kind | Rules |
| --- | --- |
| Amount | Integer minor units. Accepts `1,234.56`, Indian grouping `1,23,456.78`, decimal comma `1.234,56`, `(1,234.00)`, trailing minus, `500/-`, `Dr`/`Cr` suffixes, currency symbols and codes. Anything with letters left over is not an amount. |
| Date | Day number since 1970-01-01 (UTC). ISO, `dd/mm/yyyy` or `mm/dd/yyyy` (order inferred per column), month names, `yyyymmdd`, Excel serials and `Date` cells. |
| ID | `keyParts`: uppercase alphanumerics, digits without leading zeros, letters, whether it is an email. |
| Free text | 3+ letter/digit runs and either spaces or two words of 3+ letters (`NEFT CR-ACME-INV1023`). Hyphenated or slashed IDs (`407-3608243-6410245`, `INV/2026-27/001`) are IDs. |
| Text | NFKD, accents stripped, lowercase, punctuation to spaces, `M/s` removed. Words exclude legal suffixes and honorifics (`pvt`, `ltd`, `llp`, `enterprises`, `mr`, `shri`…). |

### How two IDs relate (`keyRelation`)

| Relation | Example | Score |
| --- | --- | --- |
| equal | `inv-12` = `INV 12` | 1 |
| close | `INV-0012` = `12`; `NEFT/INV1023` = `INV-1023`; `+91 98765 43210` = `9876543210` | 0.92 |
| weak | `PO-5521` vs `GRN-5521` (same number, incompatible prefixes) | 0.6, never a match on its own |
| different | anything else; emails are never compared by their digits | 0 |

Digits-only evidence needs 3+ digits (or 4+ with leading zeros) and compatible letters: one side has none, or one prefix contains the other.

### IDs inside free text (`refTokens`, `refFound`)

A free-text value (a bank narration) is split into reference tokens: letter/digit runs, and a letters-only word joined to a following number (`INV 1023` → `INV/1023`). An ID is found in the text when a token has the same number and:

- the same letters (`INV-0012` in `… INV 12 …`); or
- 3+ digits, 4+ including leading zeros, and the token is a bare number (`Bills 1001,1002`) or one prefix contains the other.

A bare-number ID never matches inside a lettered token, so `1234` is not found in the IFSC code `HDFC0001234` or the masked account `XXXX1234`. `suggestPairs` proposes such a pair (as `bonusOnly`) when at least 15% of one file's IDs are found in the other's text; the same text column may also be the party-name pair.

## The matching algorithm (`runMatch`)

0. **Combine line items** (only with `consolidate`). Ignore rules are applied to the original rows, rows sharing a normalised ID are summed in amount and numeric compare columns, the combined tables are matched, and every result row is mapped back to all its original rows (`3 rows with the same order-id combined · …`). `suggestConsolidate` proposes it when one file repeats an ID on 30%+ of rows that the other has once.

1. **Prepare.** Each pair's columns are normalised once into typed arrays. Rules are applied. Empty rows and ignored rows are counted as ignored.

2. **Index file B.**
   - IDs: exact keys, digits, last 10 digits of phone-like values, and the digits of reference tokens in free text.
   - Amounts: B rows sorted by absolute amount.
   - Text: a `TextIndex` with postings for words, 3- and 2-letter prefixes of words without digits, and sorted word pairs, plus an exact map.

3. **Candidates per A row.** An exact ID skips other blocking for that row. Otherwise: the nearest amounts in the tolerance window (up to 40, date-filtered), name candidates (shortlisted by shared-key weight with a histogram cut, re-ranked by bigram overlap), and IDs found in text in either direction.

4. **Score each candidate.** Each paired field gives a component in 0..1, or "missing":
   - ID: by `keyRelation`, or 0.92 when found in the other side's text. `bonusOnly` ignores disagreement.
   - Amount: equal = 1; within tolerance = 0.95 → 0.70; outside = 0; opposite direction = 0 when the pair requires matching directions and the relation is known.
   - Date: same day = 1; within window = 0.95 → 0.60; outside = 0.
   - Text: identical = 1; at or above the threshold maps to 0.75..1; below = similarity × 0.6.

   The score is the weighted mean of present components (weights: ID 4, amount 3, date 1.5, text 2.5). A `required` component that is 0 **or missing** rules the pair out. An amount or a date on its own is multiplied by 0.85. An equal ID lifts the score to at least 0.90, a close or found one to at least 0.84.

   Text similarity is the best of: the edit ratio on the normalised strings, on sorted words, a token-set ratio × 0.95 (2+ shared words), and, for a name inside a longer description, the edit ratio against every run of the same number of consecutive words × 0.95 (only runs that line up with the name's first or last word).

5. **Directions.** For each amount pair, learn the sign relation from candidate edges at or above the match threshold whose amounts agree: opposite if 80%+ of at least 5 such edges have opposite signs, same if 80%+ have the same sign. With `matchSign` and a known relation, edges are re-scored so a receipt cannot pair with a payment. Opposite relations are reported in a note.

6. **Phase 1a: anchored matches.** Edges at or above the match threshold resting on ID evidence (≥ 0.92) are assigned one-to-one first.

7. **Fee learning.** For amount pairs with a % tolerance: if at least 8 anchored pairs have B/A ratios within 1% of each other (10th–90th percentile) and the median is at least 0.2% from 1, that ratio is applied, the leftover tolerance tightens, remaining edges are re-scored and unmatched A rows search again around `amount × ratio`.

8. **Phase 1b.** Remaining strong edges are assigned one-to-one.

9. **Phase 2: grouping** (when `groups` is set and an amount pair exists). For each unmatched target row, look for 2..maxSize unmatched rows on the group side that add up to it (fee- and sign-adjusted), within max(absolute tolerance, min(%, 0.5%)).
   - A target that carries its own ID (compared whole) with no counterpart on the group side is skipped: it is a missing row, not a bundle.
   - Normal groups: the pool is rows quoting the target's ID (or quoted by it, `Bills 1001,1002`), then rows with a similar name (60 name hits) or within the date window. Meet-in-the-middle over the 24 best-ranked rows, then pairs and triples over a larger pool.
   - `anyParty` groups (batch deposits): names do not narrow the pool. The search walks back from the target's date one 2-day cluster of group rows at a time, closest first, so every pool stays small and chance sums stay rare.
   - Preference: smallest difference, fewest rows, closest dates.

10. **Phase 3: review.** Remaining edges between the review and match thresholds are assigned one-to-one into Needs review.

11. **Leftovers** go to Only in A / Only in B, with the best rejected score or the required value that is empty.

12. **Differences.** Matched rows go to "matched with differences" when a paired value genuinely differs. Not differences: a payment dated after its invoice inside the window; `Pvt Ltd` vs `Private Limited`; `INV-1057` vs `1057`; a value missing on one side; a fee explained by the learned ratio; an ID compared with free text; a name found word for word (or as a similar run of words, allowing bank truncation) inside a longer description.

### One-to-one assignment

Edges are split into connected components with union-find. A single edge or a star takes the best edge; components up to 40 × 40 are solved exactly with the Hungarian method (maximising total score, then the number of pairs; a 1e-9 × rank term makes the optimum unique); larger ones use a deterministic greedy pass.

### Determinism

Every sort has a total order ending in row indexes; there is no randomness and no time-dependent decision. Property tests check that shuffling rows or swapping A and B does not change the pairs. The Excel export records the engine version and a SHA-256 fingerprint of both tables plus the configuration.

## The user's changes (`review.ts`)

The engine's `MatchResult` is never modified. The user's changes live in an `Edits` value: review decisions by result index, result rows they unmatched, and manual links. `effectiveRows(result, edits)` produces what the screen, the counts and both exports show. Each change returns a new `Edits`, so undo is a stack of previous values. Manual links are explained by `explainLink`, which scores the selected rows with the run's configuration and reads ambiguous dates the way the full columns are read.

## The worker client

`EngineClient` wraps the worker in promises with progress events. It keeps the loaded `File`s, so after a cancel (the worker is terminated) or a crash (`onerror`, usually out of memory) it starts a new worker, reloads both files with the chosen sheets, and makes the next call wait for that. Late answers from a replaced worker are ignored.

## Privacy and offline

- **Content-Security-Policy** (`src/lib/csp.ts`), delivered as a `<meta>` tag because the site is static: `connect-src 'self'` blocks fetch, XHR, WebSocket and beacons to other origins; images, frames, objects and forms are locked down. Inline scripts and styles are allowed because the static export inlines its bootstrap data. A meta policy cannot stop top-level navigation; the end-to-end tests cover what the app itself does.
- **Service worker** (`scripts/postbuild.mjs` writes `out/sw.js`): precaches every built file under a cache named after a hash of all files. Navigations are network-first with the cached page as fallback; other files come from the cache. Worker scripts are served as fresh `Response`s so the bundler's `#params=` bootstrap data in the worker's URL survives.

## Performance notes

| What | Bound |
| --- | --- |
| Rows with an exact ID | Constant work |
| Amount windows | Up to 40 candidates, at most 5,000 scanned |
| Text shortlists | Up to 3 × the requested candidates re-ranked (at most 300) |
| Digit postings | Skipped above 200 rows (a column of small numbers is not evidence) |
| Grouping | 60 name hits per target with a similarity cache per target name, or 1,500 rows of the date window; batch deposits search 2-day clusters |

Browser memory is the practical ceiling: files up to 50 MB load with no warning, files above 300 MB are refused. A worker holding two 100k-row tables is fine on a laptop.

## Why not DuckDB-WASM or SheetJS

See [DECISIONS.md](DECISIONS.md).
