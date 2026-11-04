# Roadmap

## Status (v0.1.0)

**Built and tested:**

- **Engine:** five presets, learned fee ratios, grouped matching, Hungarian assignment, explanations, deterministic results.
- **Files:** CSV/TSV/XLSX parsing with header and delimiter detection; Excel export.
- **Review and recipes:** keyboard review; saved recipes in `localStorage`.
- **Site:** landing page with a live demo, seven task pages, privacy page.
- **Tests:** 86 unit tests and 29 Playwright tests; CI on GitHub Actions.

**Not built yet (needs your accounts or decisions):**

- Hosting and a domain (see DEPLOYMENT.md).
- Accounts, Pro billing and synced recipes. The original spec planned Supabase (Auth + Postgres with row-level security) and a merchant-of-record provider (Paddle, Lemon Squeezy or Dodo Payments); the schema and API are in the research document. Only settings and run counts would ever be stored server-side.
- Analytics. Privacy-respecting event counts (no file contents) are needed to measure the kill criteria below.

## Validate before building more

From the research ("Risks, kill criteria and validation"):

- [ ] Talk to 10 people who reconcile monthly: bookkeepers, Indian CAs, online sellers, ops staff. Ask what they reconcile, how often, how many hours it takes, which tools they use, and how they react to $12/month.
- [ ] Collect 5 real, anonymised file pairs and add them as golden tests next to the generated fixtures.
- [ ] Run those pairs through the AI assistants built into Excel and through general chat assistants, and write down where each fails.
- [ ] Check search volumes for the seven task-page queries in Keyword Planner or Ahrefs.
- [ ] Share the deployed site in two communities (r/Bookkeeping, r/excel, CA Club India) where the rules allow.

**Kill or pivot thresholds, 30 days after launch:**

- [ ] At least 300 runs a week.
- [ ] At least 20 users rerun a recipe twice.
- [ ] At least 10 paying customers once billing exists.
- [ ] Clearly more accurate than AI agents on grouped cases.

If these miss, narrow to the payout auditor vertical or pivot to PDF accessibility.

## Next features, in order

1. **Real-file golden tests:** the most valuable accuracy work.
2. **Report presets** for Stripe, Razorpay, PayPal, Shopify, and Amazon/Flipkart India settlement files. These need column mappings and fee semantics; refunds and chargebacks as negative lines.
3. **Learning from review:** turn accepted and rejected pairs into rules (prefix stripping, name aliases), stored in the recipe.
4. **Accounts and Pro:** synced recipes, run history and team sharing (Supabase + merchant of record).
5. **Very large files:** DuckDB-WASM blocking or a Tauri desktop build for files over about 1 GB.
6. **Excel add-in / Google Sheets add-on** using the same engine package.
7. **Open-source the engine** as a package plus a CLI (`samesame a.csv b.csv --preset payments-invoices`) for developer distribution.

## Known limitations

- Old `.xls`, `.ods` and `.numbers` files must be re-saved as `.xlsx` or `.csv`.
- Dates in a column whose every value is ambiguous (like `03/04/2026`) default to day-first. Users can switch to month-first per pair.
- Grouping searches at most 24 ranked candidates exhaustively, then pairs and triples among up to 400. Groups of four or more inside a very large pool can be missed.
- Matching is in memory. Two files of a few hundred thousand rows each are fine on a laptop, but phones have less memory.
- Recipes are per browser until accounts exist.
