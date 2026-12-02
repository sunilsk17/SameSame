# Why SameSame

This file records why SameSame was built and the evidence behind the decision, so the repository explains itself. The original study compared 28 problems and 24 product opportunities; its conclusions are below.

## The decision

Build a private, in-browser reconciliation tool for two messy spreadsheets. It scored 42/50 against PDF accessibility (37), a marketplace payout auditor (33), ad-free sign-up sheets (30), Publisher file rescue (28) and the original PagePulse idea (28).

## Why not PagePulse (website change alerts)

Semantic change detection already ships:

- Visualping launched AI "Important Alerts" in May 2025 and AI Reports in March 2026.
- PageCrawl includes AI summaries on its free plan.
- changedetection.io is open source (about 30k GitHub stars) with an $8.99/month hosted plan.

The business also has structural noise, per-user headless-browser costs, bot blocking and built-in churn.

## The 2026 pattern

Simple utilities now attract many AI-built clones within months. Research found clones for exam photo resizers, Splitwise alternatives, lab-report trackers, wedding gift registers and career-page job alerts. Meanwhile AI assistants inside Excel (such as Copilot Agent Mode) absorb simple spreadsheet chores.

What survives is hard engineering on messy data, privacy, network effects or curated data.

## Evidence for reconciliation

These findings come from web search results:

- Microsoft's Spreadsheet Compare ships only with enterprise Office editions.
- Power Query's fuzzy merge produces false matches at low thresholds, cannot mix exact and fuzzy keys, and can be very slow on large tables.
- QuickBooks cannot link two bank transactions to one invoice through bank feeds.
- Direct web competitors found had little traction: ReconFiles had 0 Product Hunt upvotes, and EasyReconcile had about 30 ratings.
- Buyers pay for adjacent tools:
  - Datablist: $25–50/month (reported)
  - Link My Books: from $17/month
  - Ablebits: lifetime Excel add-in licences
  - DataSnipper: $1B valuation (Series B, early 2024)

## Differentiation built into the MVP

- **Hard cases:** many-to-one and instalment grouping, fee learning, and typo-tolerant names that don't merge different people.
- **Same answer every time:** deterministic results with a reason per row and an input fingerprint in the export.
- **Private:** runs on the user's device and works offline. The e2e tests prove both.
- **Repeatable:** recipes for monthly reruns.

## Biggest risk

AI agents in Excel may become good enough for most reconciliations, leaving only privacy-bound and large jobs. ROADMAP.md lists the validation steps and the kill criteria.

## November 2026 update

Research done before v0.2 (see [PLAN-v0.2.md](PLAN-v0.2.md)) to decide what "ready for other people" means. Sources are web search results; vendor claims are marked as such.

### The market moved

- **Microsoft shipped reconciliation into Copilot in Excel.** New accounting capabilities announced in late October 2026 "reconcile accounts: compare balances and transactions, identify discrepancies, and prepare reconciling items for review". They are early access only (Frontier programme), with an optional audit trail in the chat history. Microsoft reported 8,000+ users invoking accounting skills 44,000+ times in an Insiders test. Sources: [CPA Practice Advisor](https://www.cpapracticeadvisor.com/?p=192906), [Microsoft 365 blog, June 2026](https://microsoft.com/en-us/microsoft-365/blog/2026/06/25/copilot-in-excel-built-for-the-era-of-frontier-finance), [Microsoft Learn: Reconciliation in Excel (preview)](https://learn.microsoft.com/en-us/training/copilot-for-finance/get-started-copilot-for-finance/reconcile-data).
  - **What this means:** the "biggest risk" above is now real for Microsoft 365 Frontier users. SameSame's lasting differences are: no licence, data never leaves the device (enforced, not promised), the same answer every run, and the hard cases (grouping, fees, references in narrations) handled by code that can be tested.
- **New direct competitors, both small:**
  - **SheetPair** (Product Hunt, April 2026): in-browser with Web Workers, exact / Jaro–Winkler / numeric-tolerance matching, CSV and Excel export. Free tier: 3 comparisons a month up to 1,000 rows; paid from $19/month. Source: [Product Hunt](https://www.producthunt.com/products/sheetpair) (vendor listing).
  - **Two-File Reconciliation** (Google Sheets / Excel add-on): matches on one key column with near-matching; free up to 1,000 rows a side; Pro £12/month. Source: [Google Workspace Marketplace](https://workspace.google.com/marketplace/app/twofile_reconciliation/299139058171) (vendor listing, no reviews).
  - **What this means:** "private, in-browser" alone is no longer unique. SameSame must win on accuracy for hard cases, on having no row limits, and on fitting real bank and gateway files. Both competitors export CSV, which SameSame lacked.

### What reconciliation products have in common

Enterprise and accounting tools (Oracle Fusion Cash Management, Microsoft Dynamics 365, Workday, insightsoftware, Odoo, Tally) agree on a core feature set:

- **Manual match and unmatch**, per line and in bulk, because automatic matching is sometimes wrong. Source: [insightsoftware transaction matching](https://accountreconciliation-docs.insightsoftware.com/hc/en-us/articles/45047197841549-Transaction-Matching-for-Bank-Account-Reconciliations), [PENTA bank rec guide](https://pentatech.atlassian.net/wiki/spaces/KCSLIVE/pages/2690862).
- **One-to-many and many-to-many** matching, where group totals must agree. Sources: [Oracle reconciliation matching rules](https://docs.oracle.com/en/cloud/saas/financials/24d/faipp/reconciliation-matching-rules.html), [Dynamics 365 matching rules](https://learn.microsoft.com/en-us/dynamics365/finance/cash-bank-management/set-up-bank-reconciliation-matching-rules).
- **Rules** on amount, date, reconciliation reference and transaction type; Odoo-style rules add reference regex and label keywords. Sources: Oracle (above), [ecosire Odoo module](https://ecosire.com/apps/odoo/advanced-bank-reconciliation) (vendor page).
- **Tally's auto bank reconciliation** needs the instrument (cheque) number, amount and date; a cheque's clearing date is stored as the voucher's Bank Date, often days after the voucher date. Source: [Tally help: Bank Reconciliation](https://help.tallysolutions.com/docs/te9rel52/Reports/Display_Registers_Ledgers/Bank_Reconciliation.htm), [Tally help: Auto Bank Reconciliation](https://help.tallysolutions.com/docs/te9rel52/Banking/Auto_Bank_Reconciliation.htm).

SameSame v0.1 had one-to-many (grouping) and rules (prefix, ignore), but no manual match or unmatch and no reference-in-text matching.

### What the files look like

- **Indian bank statements** use `Date, Narration, Chq./Ref.No., Value Dt, Withdrawal Amt., Deposit Amt., Closing Balance`, with money in and money out in separate columns. Narrations embed UTRs, UPI ids, IFSC codes and, sometimes, invoice numbers. Source: statements published as PDFs on government and court sites found in search; no official export specification was found.
- **"Excel" downloads are often HTML.** Many web applications save an HTML table with an `.xls` name; Excel opens it with a format warning, and strict parsers fail. Sources: [Atlassian community](https://community.atlassian.com/forums/Jira-questions/Error-opening-the-xls-file-from-the-issue-navigator/qaq-p/193360), [Microsoft KB 948615](https://support.microsoft.com/kb/948615), [Power BI community](https://community.fabric.microsoft.com/t5/Power-Query/Cannot-open-xls-by-power-bi/m-p/745046).
- **Razorpay settlement recon reports** list every payment, refund and adjustment against each settlement, with `entity_id`, `order_id`, `settlement_id` and `settlement_utr`. Sources: [Razorpay reports list](https://razorpay.com/docs/payments/dashboard/reports/list-of-reports.md), [Razorpay settlement recon API](https://razorpay.com/docs/api/settlements/fetch-recon.md).
- **Amazon settlement reports (V2)** have several rows per `order-id`, using `amount-type`, `amount-description` and `amount` for price, commission and fees. A single order must be summed before it can be compared with an order list. Sources: [Amazon SP-API settlement report types](https://developer-docs.amazon.com/sp-api/docs/report-type-values-settlement), [Seller forum](https://sellercentral-europe.amazon.com/seller-forums/discussions/t/328bfeed-9007-478e-bea8-20b370db2cde).
- **Stripe's payout reconciliation report** is itemised per balance transaction (`balance_transaction_id`, `reporting_category`), with amounts in major units. Source: [Stripe docs: payout reconciliation](https://docs.stripe.com/reports/payout-reconciliation).

### Technical findings

- **SheetJS on npm is stuck at 0.18.5**, which is affected by CVE-2023-30533 (prototype pollution when reading crafted files, fixed in 0.19.3) and CVE-2024-22363 (ReDoS, fixed in 0.20.2). Fixed builds are only distributed from SheetJS's own CDN. Sources: [GitLab advisory](https://advisories.gitlab.com/pkg/npm/xlsx/CVE-2023-30533/), [cvefeed CVE-2024-22363](https://cvefeed.io/vuln/detail/CVE-2024-22363), [SheetJS issue 2961](https://git.sheetjs.com/sheetjs/sheetjs/issues/2961). The CDN is not reachable from this project's build environment, so v0.2 reads `.xls` and `.ods` with its own small readers instead (see DECISIONS.md).
- **Content-Security-Policy in a static export:** a `<meta http-equiv>` policy works without a server, but cannot carry `frame-ancestors` or violation reports; nonces need per-request rendering, which a static export does not have. `connect-src` works in a meta policy, which is the directive that blocks uploads. Sources: [Next.js CSP guide](https://nextjs.org/docs/pages/guides/content-security-policy), [frontendchecklist CSP rule](https://frontendchecklist.io/rules/security/content-security-policy).

### Pain points repeated across guides

Missed and duplicated entries, exports with different columns and date formats, cryptic bank descriptions, and one deposit covering several invoices. Excel guides still rely on SUMIF and VLOOKUP. Sources: [thebricks bank reconciliation guide](https://www.thebricks.com/resources/how-to-do-bank-reconciliation-in-excel), [doublehq](https://doublehq.com/?p=2423) (vendor content).
