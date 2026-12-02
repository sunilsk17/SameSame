# Decisions

Short records of choices that shape the code, with the reasons and what would change them. Newest first.

## Hand-written service worker instead of a PWA plugin

**Decision:** `scripts/postbuild.mjs` writes `out/sw.js` after `next build`, with the exact list of exported files and a content-hash cache name.

**Why:** the site is a static export built with Turbopack. The common plugins (Serwist, next-pwa) hook into webpack builds and add configuration for little gain here: the file list is simply the contents of `out/`. A 60-line worker is easy to read and to test end to end (the offline test reloads the page with the network off and reconciles files).

**Watch out for:** worker scripts carry bootstrap data in their URL (`#params=`). A worker takes its address from the response, so cached worker scripts are served as fresh `Response` objects. Without that, the engine fails on the second visit.

## Content-Security-Policy as a meta tag

**Decision:** every page carries the policy in `src/lib/csp.ts` as `<meta http-equiv>`, in production builds.

**Why:** the product's main promise is that files never leave the device. A test can show that the app does not upload anything; a policy makes the browser refuse uploads to any other origin even if a future change or a dependency tried. A meta tag works on every static host without server configuration. It cannot carry `frame-ancestors` or reporting, and it cannot use nonces, so inline scripts are allowed (the static export needs them). Hosts that can send headers may add the same policy as a header plus `frame-ancestors 'none'` (see DEPLOYMENT.md).

## The user's changes are kept apart from the result

**Decision:** review decisions, unmatched pairs and manual links live in `review.ts` as an immutable `Edits` value; the engine's `MatchResult` is never modified.

**Why:** undo becomes a stack of values; counts, the grid and both exports derive from one function (`effectiveRows`); and a report can say exactly what the engine found and what a person changed.

## Combining line items wraps the matcher

**Decision:** `consolidate` is implemented around `runMatch` (sum, match, map back) rather than inside the scoring.

**Why:** the core stays unchanged and every existing test still applies; the wrapper has its own scenario test (Amazon-style settlement lines) and maps every original row back exactly once.

## Learned sign relation instead of a fixed convention

**Decision:** whether two files record money in with the same or opposite sign is learned from strong candidate pairs, and enforced only when a pair asks for it (`matchSign`, on in the bank reconciliation task).

**Why:** "Debit" means money in for a bank ledger in the books and money out on a bank statement. A fixed convention would be wrong for half the files; the data decides, and the note tells the user what was learned.

## Batch deposits searched by day clusters

**Decision:** groups that may span parties (`anyParty`) search one 2-day cluster of rows at a time, walking back from the credit date.

**Why:** with hundreds of entries in a ±10-day window, subset sums hit the target by chance. Cheques on one deposit slip are booked on the same day or the day before, so small pools find the real group first. On the dense 10,000-row benchmark this moved group precision from 87.8% to 98.9% and recall from 32% to 95%.

## Own readers for .xls and .ods instead of SheetJS

**Decision:** `cfb.ts` + `xls.ts` read legacy Excel files; `ods.ts` reads OpenDocument with fflate and saxen (already shipped with read-excel-file).

**Why:** the npm registry only carries SheetJS 0.18.5, which is affected by CVE-2023-30533 (prototype pollution on crafted files) and CVE-2024-22363 (ReDoS). Fixed builds are only distributed from SheetJS's own CDN. Shipping a known-vulnerable parser for files users pick themselves is not acceptable, and a values-only reader is small: about 400 lines, about 35 KB gzipped for the whole worker. The readers are checked cell by cell against xlrd on files written by LibreOffice, plus hand-built files for record types LibreOffice never writes.

**Would change if:** a maintained, audited reader with a clean npm release appears.

## A pure TypeScript engine, no DuckDB-WASM

**Decision:** blocking and scoring are plain TypeScript over typed arrays.

**Why:** the same code runs in the browser worker, Node tests, the benchmark and the CLI; there is no 7 MB WASM download and no cross-origin isolation headers, so any static host works. Tens of thousands of rows reconcile in seconds.

**Would change if:** users regularly bring files of several hundred thousand rows per side. DuckDB-WASM or a desktop build is the plan for that (see ROADMAP.md).

## MIT licence

**Decision:** the code is MIT-licensed.

**Why:** it lets anyone use, change and embed the engine, which suits a privacy tool that people should be able to audit and self-host.
