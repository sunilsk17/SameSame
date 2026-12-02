/**
 * Accuracy and speed benchmark on generated data with known answers.
 *   npm run bench            # default sizes
 *   npm run bench -- 100000  # one size for every scenario
 */
import { addDerivedColumns, autoConfig, profileTable, runMatch, type PresetId } from "../src/lib/engine/index";
import { evaluate } from "../src/lib/fixtures/evaluate";
import {
  booksAndBank,
  invoicesAndBankStatement,
  invoicesAndPayments,
  ordersAndPayouts,
  registrationsAndPayments,
  twoVersions,
  type Fixture,
} from "../src/lib/fixtures/generate";

const sizes = process.argv[2] ? [Number(process.argv[2])] : [1000, 20000];
const cases: [string, PresetId, (n: number) => Fixture][] = [
  ["payments-invoices", "payments-invoices", (n) => invoicesAndPayments(n)],
  ["invoices-vs-statement", "payments-invoices", (n) => invoicesAndBankStatement(n)],
  ["bank-reconciliation", "bank-reconciliation", (n) => booksAndBank(n)],
  ["payouts-orders", "payouts-orders", (n) => ordersAndPayouts(n)],
  ["names", "names", (n) => registrationsAndPayments(n)],
  ["versions", "versions", (n) => twoVersions(n)],
];
const pct = (x: number) => (x * 100).toFixed(1).padStart(5) + "%";
console.log("scenario               rows     ms   pairP  pairR  grpP   grpR   overallR");
for (const n of sizes) {
  for (const [name, preset, make] of cases) {
    const fx = make(n);
    // As when the files are loaded in the app: derived columns (net amounts) are added.
    const a = addDerivedColumns(fx.a).table, b = addDerivedColumns(fx.b).table;
    const t0 = performance.now();
    const cfg = autoConfig(a, b, preset, { a: profileTable(a), b: profileTable(b) });
    const res = runMatch(a, b, cfg);
    const ms = performance.now() - t0;
    const acc = evaluate(res, fx.truth);
    console.log(
      `${name.padEnd(21)} ${String(n).padStart(6)} ${ms.toFixed(0).padStart(6)}  ${pct(acc.pairPrecision)} ${pct(acc.pairRecall)} ${pct(acc.groupPrecision)} ${pct(acc.groupRecall)} ${pct(acc.overallRecall)}`,
    );
  }
}
