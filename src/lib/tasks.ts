import type { PresetId } from "./engine/types";

export interface Task {
  slug: string;
  /** Short label for navigation. */
  nav: string;
  /** H1 and the search phrase the page answers. */
  title: string;
  metaDescription: string;
  preset: PresetId;
  intro: string;
  steps: string[];
  faq: { q: string; a: string }[];
}

export const TASKS: Task[] = [
  {
    slug: "match-payments-to-invoices",
    nav: "Match payments to invoices",
    title: "Match payments to invoices, even when one payment covers several",
    metaDescription:
      "Upload your invoice list and bank or payment export. SameSame pairs every payment with its invoice, finds payments that cover several invoices and invoices paid in parts, and lists what is unpaid. Runs in your browser.",
    preset: "payments-invoices",
    intro:
      "Customers rarely pay one invoice at a time with a clean reference. SameSame matches on the invoice number when it is there, and otherwise on amount, date and payer name, then looks for payments that add up to several invoices and invoices paid in instalments.",
    steps: [
      "Drop in your invoice list (from Tally, Zoho, QuickBooks or a spreadsheet) as file A.",
      "Drop in the payments: a bank statement export or a payment gateway report, as file B.",
      "Check the suggested column pairs (invoice number, amount, date, customer) and press Reconcile.",
      "Review the few uncertain pairs, then export a workbook with one tab per result.",
    ],
    faq: [
      { q: "What if the payment reference is missing?", a: "References are used when present. Without one, rows are matched on amount within your tolerance, a date window and a fuzzy comparison of the payer and customer names." },
      { q: "Can it handle one payment for three invoices?", a: "Yes. After one-to-one matching, SameSame searches the remaining invoices of a similar customer for combinations that add up to each unmatched payment, and the reverse for instalments." },
      { q: "Is my bank data uploaded anywhere?", a: "No. Files are read and matched inside your browser tab. The privacy page shows how to confirm this with your browser's network panel." },
    ],
  },
  {
    slug: "bank-reconciliation-statement",
    nav: "Bank reconciliation (BRS)",
    title: "Bank reconciliation: match your books with the bank statement",
    metaDescription:
      "Reconcile your cash book or bank ledger with the bank statement in your browser. Finds cheques that cleared days later, batch deposits, unpresented cheques and bank charges, and never pairs a receipt with a payment.",
    preset: "bank-reconciliation",
    intro:
      "Upload the bank book from your accounts software (Tally, Zoho, QuickBooks or a sheet) and the statement from your bank, including the .xls downloads that are really web pages. SameSame combines Debit and Credit columns, learns that books and bank record money in with opposite signs, matches cheques by number and date, finds slips where several cheques were deposited together, and lists what is only in the books (unpresented cheques, deposits not yet credited) and only in the bank (charges, interest).",
    steps: [
      "Export the bank ledger or cash book for the period as file A (Excel or CSV).",
      "Download the bank statement for the same period as file B (Excel, CSV or the bank's .xls).",
      "Check the suggested pairs: net amount, date, cheque or reference number, and party name. Press Reconcile.",
      "Only in Books are your reconciling items on the books side; Only in Bank statement are entries to pass in the books. Export the workbook for your BRS.",
    ],
    faq: [
      { q: "My statement has separate Debit and Credit (or Withdrawal and Deposit) columns. Is that a problem?", a: "No. SameSame adds a net amount column when it finds such a pair, and learns from the matches whether the two files use opposite signs for money in, as books and bank statements usually do." },
      { q: "Will it match a receipt with a refund of the same amount?", a: "No. In this task amounts must agree in direction, so a receipt only pairs with a deposit and a payment only with a withdrawal." },
      { q: "Can it find a deposit slip that combined several cheques?", a: "Yes. For each bank credit that has no single partner, it looks for book entries from the same day or the day before whose total equals the credit exactly." },
      { q: "My bank's .xls file will not open in other tools. Will it work here?", a: "Usually yes. Many banks send an HTML table or tab-separated text with an .xls name; SameSame reads those as well as real Excel 97–2003 files." },
    ],
  },
  {
    slug: "reconcile-payouts-with-orders",
    nav: "Reconcile payouts with orders",
    title: "Reconcile Stripe, Razorpay or marketplace payouts with your orders",
    metaDescription:
      "Check that every order was settled. SameSame learns the gateway's fee percentage from orders it can match by ID, then matches the rest by amount and date, and lists unsettled orders. Free, private, in your browser.",
    preset: "payouts-orders",
    intro:
      "Payout and settlement reports arrive net of fees and tax, so amounts never equal the order value. SameSame matches by order ID where it can, learns the typical deduction (for example 2.36%) from those rows, and uses it to match settlement lines that have no reference.",
    steps: [
      "Export your orders (Shopify, WooCommerce, your POS or a sheet) as file A.",
      "Export the settlement or payout report from Stripe, Razorpay, PayPal, Amazon or Flipkart as file B.",
      "Press Reconcile. Unsettled orders appear under Only in Orders.",
      "Export the result for your accountant or for a dispute with the gateway.",
    ],
    faq: [
      { q: "How does it handle fees?", a: "From rows matched by order ID it measures the ratio between payout and order amounts. If that ratio is consistent, the remaining rows are compared after the same deduction, and the explanation says so." },
      { q: "What about payouts that bundle several orders?", a: "Grouped matching looks for orders whose fee-adjusted amounts add up to a single payout line within a tight tolerance." },
      { q: "Which formats work?", a: "CSV, TSV, Excel .xlsx and .xls, and OpenDocument .ods. Settlement reports with several lines per order are added up per order before matching." },
    ],
  },
  {
    slug: "compare-two-excel-files",
    nav: "Compare two Excel files",
    title: "Compare two Excel files and see every changed cell",
    metaDescription:
      "Compare two versions of a spreadsheet by ID instead of by row position. See added rows, removed rows and every changed cell, then export the differences. No Microsoft 365 enterprise licence needed.",
    preset: "versions",
    intro:
      "Excel's own Spreadsheet Compare only ships with enterprise Office. SameSame lines up rows by an ID column, so sorting and inserted rows do not break the comparison, and lists every changed cell side by side.",
    steps: [
      "Drop in the older version as file A and the newer version as file B.",
      "Check the ID column it picked (employee ID, SKU, invoice number) and press Reconcile.",
      "Matched with differences lists every changed cell; Only in A and Only in B are removed and added rows.",
    ],
    faq: [
      { q: "Do the rows need to be in the same order?", a: "No. Rows are paired by the ID column, so order does not matter." },
      { q: "Are '1,000.00' and '1000' treated as different?", a: "No. Numbers are compared as numbers, and text comparisons ignore case and extra spaces." },
      { q: "How large can the files be?", a: "Tens of thousands of rows work comfortably in a modern browser; very large files depend on your device's memory." },
    ],
  },
  {
    slug: "find-missing-rows-between-two-files",
    nav: "Find missing rows",
    title: "Find rows that are in one file but not the other",
    metaDescription:
      "Which customers, SKUs or employees are in one list but missing from the other? SameSame matches by ID or email, forgiving case, spaces and leading zeros, and lists what is missing on each side.",
    preset: "missing-rows",
    intro:
      "Use it for CRM vs billing lists, stock lists vs a supplier catalogue, or payroll vs HR records. IDs are compared after removing case, spaces and punctuation, and a number with a prefix (INV-0012) still matches the bare number (12).",
    steps: ["Drop in both lists.", "Check the key column pair (ID, email, phone).", "Read Only in A and Only in B, or export them."],
    faq: [
      { q: "Is this the same as VLOOKUP?", a: "It does what a VLOOKUP in both directions does, without formulas, and it also forgives formatting differences that make VLOOKUP return #N/A." },
      { q: "Can I match on two columns?", a: "Yes. Add a second key pair; rows then need to agree on the combination." },
    ],
  },
  {
    slug: "fuzzy-match-two-lists",
    nav: "Fuzzy match two lists",
    title: "Fuzzy match two lists of names",
    metaDescription:
      "Match names that are spelled differently, in a different order or in capitals: 'Priya Sharma' and 'SHARMA PRIYA', 'Acme Traders Pvt Ltd' and 'ACME TRADERS'. Every match comes with a similarity score and a reason.",
    preset: "names",
    intro:
      "SameSame compares names after removing case, punctuation and legal suffixes, tolerates typos and swapped letters, ignores word order, and uses an email or phone column as decisive evidence when both lists have one.",
    steps: ["Drop in both lists.", "Check the name pair and the optional email or phone pair.", "Review the uncertain pairs it flags, then export."],
    faq: [
      { q: "Won't it merge different people with similar names?", a: "Similarity is based on edit distance rather than shared prefixes, so 'Anita Shah' and 'Anil Shah' stay apart at the default threshold. Borderline pairs go to Needs review instead of being matched." },
      { q: "Can I change how strict it is?", a: "Yes. Set the similarity threshold on the name pair: 0.85 is the default, 0.95 is strict." },
    ],
  },
  {
    slug: "who-has-not-paid",
    nav: "Who has not paid?",
    title: "Find out who registered but has not paid",
    metaDescription:
      "Compare your registration or member list with the payments received and get the list of people who still owe, even when payers' names are misspelled or emails are missing.",
    preset: "names",
    intro:
      "For events, clubs, classes and housing societies: put the people who should pay in file A and the payments received in file B. Everyone left under Only in A still needs a reminder.",
    steps: ["Drop in the registrations or member list.", "Drop in the payments export (UPI, bank or payment gateway).", "Press Reconcile and export Only in A as your reminder list."],
    faq: [
      { q: "What if someone paid under a different name?", a: "Names are matched fuzzily and an email or phone match is decisive. Anything uncertain is put in Needs review for you to confirm." },
      { q: "Can I check amounts too?", a: "Yes. Add an amount pair to flag people who paid the wrong amount under Matched with differences." },
    ],
  },
  {
    slug: "vlookup-between-two-files",
    nav: "VLOOKUP alternative",
    title: "A VLOOKUP between two files, without formulas or #N/A",
    metaDescription:
      "Look up rows from one spreadsheet in another without writing VLOOKUP or XLOOKUP. Handles text-vs-number IDs, extra spaces, leading zeros and different column names, and shows what did not match.",
    preset: "missing-rows",
    intro:
      "Most #N/A errors come from IDs stored as text in one file and as numbers in the other, trailing spaces or leading zeros. SameSame normalises all of these before comparing, and lists the rows that genuinely have no partner.",
    steps: ["Drop in both files.", "Pick the lookup column pair.", "Export the matched rows with both files' columns side by side."],
    faq: [
      { q: "Does it bring columns across like VLOOKUP?", a: "The export puts every column from both files side by side for each matched pair, which is the result a VLOOKUP would build column by column." },
    ],
  },
];

export const TASK_BY_SLUG = Object.fromEntries(TASKS.map((t) => [t.slug, t]));
