/**
 * Accuracy and speed benchmark on generated data with known answers.
 *   npm run bench            # default sizes
 *   npm run bench -- 100000  # one size for every preset
 */
import { autoConfig, profileTable, runMatch, type PresetId } from "../src/lib/engine/index";
import { evaluate } from "../src/lib/fixtures/evaluate";
import { invoicesAndPayments, ordersAndPayouts, registrationsAndPayments, twoVersions, type Fixture } from "../src/lib/fixtures/generate";

const sizes = process.argv[2] ? [Number(process.argv[2])] : [1000, 20000];
const cases: [PresetId, (n: number) => Fixture][] = [
  ["payments-invoices", (n) => invoicesAndPayments(n)],
  ["payouts-orders", (n) => ordersAndPayouts(n)],
  ["names", (n) => registrationsAndPayments(n)],
  ["versions", (n) => twoVersions(n)],
];
const pct = (x: number) => (x * 100).toFixed(1).padStart(5) + "%";
console.log("preset              rows     ms   pairP  pairR  grpP   grpR   overallR");
for (const n of sizes) {
  for (const [preset, make] of cases) {
    const fx = make(n);
    const t0 = performance.now();
    const cfg = autoConfig(fx.a, fx.b, preset, { a: profileTable(fx.a), b: profileTable(fx.b) });
    const res = runMatch(fx.a, fx.b, cfg);
    const ms = performance.now() - t0;
    const acc = evaluate(res, fx.truth);
    console.log(
      `${preset.padEnd(18)} ${String(n).padStart(6)} ${ms.toFixed(0).padStart(6)}  ${pct(acc.pairPrecision)} ${pct(acc.pairRecall)} ${pct(acc.groupPrecision)} ${pct(acc.groupRecall)} ${pct(acc.overallRecall)}`,
    );
  }
}
