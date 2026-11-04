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

Simple utilities now attract many AI-built clones within months. Research found clones for exam photo resizers, Splitwise alternatives, lab-report trackers, wedding gift registers and career-page job alerts. Meanwhile AI agents inside Excel (such as Copilot Agent Mode) absorb simple spreadsheet chores.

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
