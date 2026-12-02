# Contributing to SameSame

Thanks for helping. SameSame reconciles people's financial files, so correctness and privacy come before features. This page lists the rules every change follows and how to check them.

## Setup

You need Node.js 22.12 or newer (`.nvmrc` says 22).

```bash
npm install
npm run dev                         # http://localhost:3000
npx playwright install chromium     # once, for the end-to-end tests
```

## Before you open a pull request

```bash
npm run check    # typecheck, unit tests, build, end-to-end tests: the same steps as CI
npm run bench    # only if you touched matching, blocking or scoring
```

Paste the benchmark table from before and after your change into the pull request when you change the engine.

## Rules

1. **Nothing leaves the browser.** Never add a network call that could carry file contents, results or column names. The page's Content-Security-Policy only allows connections to its own origin, and the end-to-end test "user files never leave the browser" fails if any request carries file data. Analytics, error trackers and fonts from third-party hosts are out of scope for the same reason.
2. **The engine is pure.** `src/lib/engine` has no DOM access, no randomness and no time-dependent decisions. Every sort ends with row indexes, so the same files and settings always give the same result. The property tests check this.
3. **Precision must not drop.** Run `npm run bench` before and after any change to matching. Recall may trade off against speed or precision only with the numbers and a reason in the commit message.
4. **Test first for new matching behaviour.** Add a scenario to `src/lib/fixtures/generate.ts` (data with known answers) before adding a capability, and an accuracy test that uses it.
5. **Money is integer minor units and dates are integer day numbers.** No floating-point money comparisons.
6. **Explanations are plain English.** Users see a reason for every result ("amount differs by 0.40 · date +3 days"), never a bare score. When you add a comparison, update `describe()` in `src/lib/engine/match.ts`.
7. **File readers fail politely.** A file we cannot read gets a message that says what to do (save as .xlsx, export as CSV), never a stack trace. Readers must terminate on damaged input; add a damaged-file test when you add a reader.
8. **Docs move with the code.** Keep `docs/ARCHITECTURE.md` in sync with algorithm changes and `docs/USER-GUIDE.md` with anything a user sees. Add a line to `CHANGELOG.md`.

## Where things live

See the project layout in the [README](README.md#project-layout) and the module table in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) explains the testing strategy, how to add a preset and how to add a task page.

## Reporting bugs

Please do not attach real customer or bank files to issues. A minimal pair of files with made-up values that shows the problem is the most useful thing you can send; the issue form asks for it. For security problems, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Code of conduct

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
