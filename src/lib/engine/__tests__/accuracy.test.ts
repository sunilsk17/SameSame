import { describe, expect, it } from "vitest";
import { autoConfig, runMatch } from "../index";
import { evaluate } from "../../fixtures/evaluate";
import { addDerivedColumns } from "../derive";
import { booksAndBank, invoicesAndBankStatement, invoicesAndPayments, ordersAndPayouts, registrationsAndPayments, twoVersions } from "../../fixtures/generate";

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

  it("bank-reconciliation: books against the bank statement", () => {
    const fx = booksAndBank(2000, 16);
    const a = addDerivedColumns(fx.a).table, b = addDerivedColumns(fx.b).table;
    const config = autoConfig(a, b, "bank-reconciliation");
    const amount = config.pairs.find((p) => p.role === "amount")!;
    expect(amount).toMatchObject({ a: "Net amount (Credit − Debit)", b: "Net amount (Credit − Debit)", matchSign: true });
    const res = runMatch(a, b, config);
    expect(res.notes.join(" ")).toMatch(/opposite signs/);
    const acc = evaluate(res, fx.truth);
    expect(acc.pairPrecision).toBeGreaterThanOrEqual(0.99);
    expect(acc.pairRecall).toBeGreaterThanOrEqual(0.98);
    expect(acc.groupPrecision).toBeGreaterThanOrEqual(0.97);
    expect(acc.groupRecall).toBeGreaterThanOrEqual(0.9);
    // A refund of the same amount is never paired with the original receipt.
    for (const r of res.rows.filter((x) => x.bucket === "matched" || x.bucket === "matched_diff")) {
      const x = a.rows[r.aRows[0]].at(-1) as number, y = b.rows[r.bRows[0]].at(-1) as number;
      expect(Math.sign(x)).toBe(-Math.sign(y));
    }
  });

  it("keeps 20,000 x 20,000 keyed matching fast", () => {
    const fx = ordersAndPayouts(20000, 21);
    const t0 = performance.now();
    const res = runMatch(fx.a, fx.b, autoConfig(fx.a, fx.b, "payouts-orders"));
    expect(performance.now() - t0).toBeLessThan(15000);
    expect(evaluate(res, fx.truth).pairPrecision).toBeGreaterThanOrEqual(0.99);
  });
});

describe("line-item settlement reports (rows combined by order ID)", () => {
  it("combines each order's lines, learns the fee and finds every settled order", async () => {
    const { ordersAndSettlementLines } = await import("../../fixtures/generate");
    const fx = ordersAndSettlementLines(1500, 17);
    const config = autoConfig(fx.a, fx.b, "payouts-orders");
    expect(config.consolidate).toEqual({ side: "b", column: "order-id" });
    const res = runMatch(fx.a, fx.b, config);
    expect(res.notes.join(" ")).toMatch(/combined into/);
    expect(res.notes.join(" ")).toMatch(/85\.84% of Order Amount/);
    const key = (a: number[], b: number[]) => `${a.join(",")}|${b.join(",")}`;
    const truth = new Set(fx.truth.map((t) => key(t.aRows, t.bRows)));
    const linked = res.rows.filter((r) => r.aRows.length && r.bRows.length);
    const correct = linked.filter((r) => truth.has(key(r.aRows, r.bRows))).length;
    expect(correct / linked.length).toBeGreaterThanOrEqual(0.99); // precision
    expect(correct / fx.truth.length).toBeGreaterThanOrEqual(0.99); // recall
    // Every original line is accounted for exactly once.
    expect(res.rows.flatMap((r) => r.bRows).sort((x, y) => x - y)).toEqual(fx.b.rows.map((_, i) => i));
    expect(res.summary.rows_b).toBe(fx.b.rows.length);
  });
});
