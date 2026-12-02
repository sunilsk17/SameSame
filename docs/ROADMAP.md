# Roadmap

## Status (v0.2.0)

**Built and tested:**

- **Tasks:** payments ↔ invoices, books ↔ bank (bank reconciliation), payouts ↔ orders, missing rows, lists of people, two versions.
- **Files:** CSV/TSV, `.xlsx`, legacy `.xls`, `.ods`, and HTML or XML saved as `.xls`; header detection; net amounts from Debit/Credit columns; line items added up per ID.
- **Engine:** references found in narrations, learned fee ratios and sign conventions, grouped matching including batch deposits, Hungarian assignment, plain-English explanations, deterministic results.
- **Workflow:** review with bulk decisions, manual match and unmatch, undo, search, Excel and CSV export, recipes saved in the browser and shared as files, cancel and crash recovery.
- **Trust:** Content-Security-Policy that blocks outside connections, offline use and installation, WCAG 2.1 AA checks, open source under MIT.
- **Command-line tool** with Excel, CSV and JSON output.
- **Tests:** 179 unit, property and accuracy tests, 50 browser tests; CI on GitHub Actions.

**Not built yet:**

- Hosting and a domain (see DEPLOYMENT.md).
- Publishing the command-line tool to npm.
- Accounts, team sharing and synced recipes. If they are ever built, only settings and run counts would be stored on a server, never file contents.
- Analytics. Privacy-respecting event counts (no file contents) would be needed to measure the targets below.

## Validate with real users

- [ ] Talk to 10 people who reconcile monthly: bookkeepers, Indian CAs, online sellers, ops staff. Ask what they reconcile, how often, how long it takes and which tools they use.
- [ ] Collect 5 real, anonymised file pairs and add them as golden tests next to the generated fixtures.
- [ ] Run those pairs through the AI assistants built into Excel and through general chat assistants, and write down where each fails.
- [ ] Check search volumes for the task-page queries.
- [ ] Share the site in communities where the rules allow (r/Bookkeeping, r/excel, CA Club India).

**Targets 30 days after launch:** at least 300 runs a week, 20 users rerunning a recipe twice, and clearly better accuracy than AI assistants on grouped cases. If these miss, narrow to the marketplace payout auditor.

## Next, in order

1. **Real-file golden tests:** the most valuable accuracy work.
2. **Report presets** for Stripe, Razorpay, PayPal, Shopify and Amazon/Flipkart settlement files: known column mappings and fee semantics, refunds and chargebacks as negative lines.
3. **Learning from review:** turn accepted, rejected and manual pairs into rules (prefixes, name aliases) stored in the recipe.
4. **Many-to-many groups** (several payments for several invoices of one customer).
5. **Very large files:** DuckDB-WASM blocking or a desktop build for files over about 1 GB.
6. **Excel add-in / Google Sheets add-on** using the same engine.
7. **PDF bank statements:** table extraction is a separate, hard problem; today users download Excel or CSV.

## Known limitations

- Dates in a column whose every value is ambiguous (like `03/04/2026`) default to day-first; switch per pair.
- Grouping searches at most 24 ranked candidates exhaustively, then pairs and triples among larger pools; groups of four or more inside a very large pool can be missed.
- Batch deposits are found when the cheques are booked within a day of each other.
- Matching is in memory: two files of a few hundred thousand rows each are fine on a laptop, phones have less memory.
- A meta Content-Security-Policy cannot stop a script from navigating the whole page elsewhere; the app does no such thing and the tests check its requests.
