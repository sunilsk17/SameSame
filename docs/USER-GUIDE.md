# User guide

SameSame compares two spreadsheets and tells you which rows belong together, which differ, and what is missing on each side. Everything happens in your browser; your files are never uploaded.

## 1. Pick a task

| Task | File A | File B |
| --- | --- | --- |
| Match payments to invoices | your invoice list | bank statement or gateway export |
| Reconcile books with the bank | bank book or cash book from your accounts software | the bank's statement |
| Reconcile payouts with orders | your orders | Stripe, Razorpay, PayPal, Amazon or Flipkart settlement |
| Find missing rows | any list | any other list |
| Match two lists of people | who should be there (registrations, members) | who is there (payments, attendance) |
| Compare two versions | the older sheet | the newer sheet |

The task sets sensible defaults (tolerances, which columns must agree, whether rows may add up). You can change all of them in step 3.

## 2. Add your two files

Drop a file on each box or click **Choose a file**. Supported:

- **CSV and TSV**, any delimiter (comma, semicolon, tab, pipe) and encoding (UTF-8, UTF-16, Windows-1252)
- **Excel** `.xlsx`, `.xlsm` and older `.xls` (Excel 97–2003 and Excel 95)
- **OpenDocument** `.ods` (LibreOffice, Google Sheets download)
- **Bank and web-app downloads** that are really HTML tables or XML with an `.xls` name. The file card says *Read as HTML table saved as .xls* when that happens.

Not supported: PDF statements (download Excel or CSV from your bank instead), Apple Numbers files (export to Excel or CSV first), `.xlsb` and password-protected workbooks.

Things that happen automatically:

- **Header rows lower down** (bank statements often start with account details) are found; the card says on which line.
- **Workbooks with several sheets:** the largest visible sheet is chosen; switch with the **Sheet** menu. Hidden sheets are marked.
- **Debit and Credit in separate columns** (`Withdrawal Amt.` / `Deposit Amt.`, `Paid in` / `Paid out`): a column *Net amount (Credit − Debit)* is added, so both directions can be matched.

Files above 50 MB show a warning; files above 300 MB are refused, because the browser keeps everything in memory. Split very large files by month.

Want to try first? Click **or try it with sample files**.

## 3. Check how rows are matched

SameSame suggests which columns to compare, from their names and their values. Each line pairs a column of A with a column of B and says how to use it:

| Use as | Compared how | Options |
| --- | --- | --- |
| ID / reference | Case, spaces, punctuation and prefixes ignored: `INV-0012` = `inv 12` = `12`. An ID quoted inside a description (`UPI/…/INV 1024`) counts too. | *only count when equal*: a different value is not evidence against a match (for reference columns that are often blank or hold something else) |
| Amount | As numbers, within your tolerance | *± amount*, *± %*, *must agree*, *same direction* (money in only pairs with money in) |
| Date | Within a window of days | *± days*, how to read `03/04/2026` |
| Name / text | Typo- and word-order-tolerant; finds a name inside a bank narration | *similarity ≥* (0.85 default, 0.95 strict) |
| Compare only | Not used to match; differences are reported | |

More options below the pairs:

- **Find rows that add up**: one payment for several invoices, an invoice paid in instalments, a payout covering several orders. Choose which file's rows may be combined and the largest group. *Rows may be from different parties* allows batch deposits (several customers' cheques on one slip).
- **Add up rows that share an ID before matching**: for settlement reports with a price, a commission and a fee line per order.
- **Advanced:** the score needed to match or to go to review, and clean-up rules: remove a prefix, ignore rows containing some text (test entries, reversals), ignore rows where a column is empty (withdrawals when matching deposits).

Press **Reconcile**. Large files show progress and a **Cancel** button.

## 4. Read and fix the result

Six groups:

| Group | Meaning |
| --- | --- |
| Matched | Paired, and every compared column agrees |
| Matched, with differences | Paired, but a compared value differs; the cell is highlighted and listed |
| Adds up (grouped) | Several rows on one side add up to one row on the other |
| Needs review | Plausible pairs for you to decide |
| Only in A / Only in B | No partner found |

Every row says **why**, in words: *Invoice No found in Narration · amount equal · date +3 days*.

Notes above the table say what SameSame learned, for example that payouts are consistently 97.64% of order amounts (a fee), or that your books and the bank record money in with opposite signs.

What you can do:

- **Review**: *Accept* or *Reject* each pair, or *Accept all at or above* a confidence (and optionally reject the rest).
- **Unmatch** any pair or group that is wrong. Its rows go back to *Only in A / B*.
- **Match by hand**: tick rows in *Only in A* and in *Only in B* (any number on each side), check the totals in the bar, and press **Match selected**. The reason says *Matched by you*.
- **Undo** steps back through every change.
- **Search** filters the current list by any cell or reason.
- **Show all columns** adds the columns that are not paired.

Keyboard (click the table first): **J/K** or arrows move; in review **A** accepts, **R** rejects, **U** undoes; in the leftover lists **Space** selects.

If you change settings after a run, the result stays and is marked out of date until you reconcile again. Reconciling again clears your review changes (you are asked first).

## 5. Download

- **Download Excel report**: a *Summary* tab (files, counts, settings, notes, engine version, a SHA-256 fingerprint of both files and the settings) and one tab per group with both files' columns side by side.
- **CSV**: one file with a *Result* column, for other tools.

Both include your review decisions, unmatches and manual matches. The fingerprint lets you show later that a report came from exactly these files and settings.

## 6. Do it again next month: recipes

Below the results, name and **Save as recipe**. Next month, load the new files and pick the recipe from the list in step 3; it is offered when the files have the columns it needs.

Recipes hold column names and settings, never data, and are stored in this browser. To use one in another browser or give it to a colleague, open **Saved recipes** and **Download recipes as a file**; they choose **Import recipes…** in step 3.

## Offline and installing

After your first visit the site is stored by your browser: it opens and works with no internet connection. In Chrome or Edge choose **Install SameSame** from the address bar or menu to open it like an app.

## Command line

For scheduled or repeated jobs, the same engine runs on files on your computer. From a copy of the repository:

```bash
npm install
npm run cli -- invoices.xlsx statement.xls --preset payments-invoices --out report.xlsx
```

Options: `--preset`, `--sheet-a` / `--sheet-b`, `--recipe recipes.json` (a recipe file from the website), `--out report.xlsx|report.csv`, `--json`, `--fail-on-unmatched` (exit code 2 if anything is left over), `--quiet`. `npm run build:cli` makes a single `dist/samesame.mjs` that runs with Node 22 alone.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| "No column pairs were found automatically" | Add a pair yourself: pick the ID, amount or name column on each side. |
| Most rows are Only in A and Only in B | Check that the pairs compare the right columns, and widen the date window or amount tolerance. For bank statements, pair the invoice number with the narration column. |
| Dates are a month off | Set *Read 03/04 as* on the date pair (day first or month first). |
| Amounts never match against a bank statement | Pair with the Deposit (or Net amount) column, not the balance. |
| A wrong pair was matched | Unmatch it. If it happens often, raise *Match when score ≥* or tick *must agree* on the amount. |
| The tab became slow or the engine stopped | The files are too large for this device's memory. Remove columns you do not need or split by month. |
| My bank's `.xls` says "could not be read" | Open it in Excel or LibreOffice and save as `.xlsx` or `.csv`, and please report it (with made-up data) so the reader can be fixed. |
