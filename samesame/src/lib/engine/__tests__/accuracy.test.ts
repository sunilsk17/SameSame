import { describe, expect, it } from "vitest";
import { autoConfig, runMatch } from "../index";
import { evaluate } from "../../fixtures/evaluate";
import { addDerivedColumns } from "../derive";
import { invoicesAndBankStatement, invoicesAndPayments, ordersAndPayouts, registrationsAndPayments, twoVersions } from "../../fixtures/generate";

// Launch acceptance criteria: 1:1 precision >= 0.98 and recall >= 0.95; grouped precision >= 0.95.
describe("accuracy on generated data with known answers", () => {
  it.each([
    ["payments-invoices", () => invoicesAndPayments(2000, 11)],
    ["payouts-orders", () => ordersAndPayouts(2000, 12)],
    ["names", () => registrationsAndPayments(2000, 13)],
    ["versions", () => twoVersions(2000, 14)],
  ] as const)("%s", (preset, make) => {
    const fx = make();
    const acc = evaluate(runMatch(fx.a, fx.b, autoConfig(fx.a, fx.b, preset)), fx.truth);
    expect(acc.pairPrecision).toBeGreaterThanOrEqual(0.98);
    expect(acc.pairRecall).toBeGreaterThanOrEqual(0.95);
    expect(acc.groupPrecision).toBeGreaterThanOrEqual(0.95);
    expect(acc.overallRecall).toBeGreaterThanOrEqual(0.97);
  });

  it("payments-invoices against a raw bank statement (references only inside narrations)", () => {
    const fx = invoicesAndBankStatement(2000, 15, 0.2);
    const b = addDerivedColumns(fx.b).table; // as when the file is loaded
    const config = autoConfig(fx.a, b, "payments-invoices");
    expect(config.pairs.find((p) => p.role === "key")).toMatchObject({ a: "Invoice No", b: "Narration", bonusOnly: true });
    const acc = evaluate(runMatch(fx.a, b, config), fx.truth);
    expect(acc.pairPrecision).toBeGreaterThanOrEqual(0.98);
    expect(acc.pairRecall).toBeGreaterThanOrEqual(0.95);
    expect(acc.groupPrecision).toBeGreaterThanOrEqual(0.95);
    expect(acc.groupRecall).toBeGreaterThanOrEqual(0.9);
    expect(acc.overallRecall).toBeGreaterThanOrEqual(0.97);
  });

  it("keeps 20,000 x 20,000 keyed matching fast", () => {
    const fx = ordersAndPayouts(20000, 21);
    const t0 = performance.now();
    const res = runMatch(fx.a, fx.b, autoConfig(fx.a, fx.b, "payouts-orders"));
    expect(performance.now() - t0).toBeLessThan(15000);
    expect(evaluate(res, fx.truth).pairPrecision).toBeGreaterThanOrEqual(0.99);
  });
});
