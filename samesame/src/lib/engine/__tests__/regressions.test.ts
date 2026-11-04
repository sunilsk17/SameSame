/**
 * Regression tests for bugs found in the v0.2 review (docs/PLAN-v0.2.md, "Bugs").
 * Each test reproduces the original failure.
 */
import { describe, expect, it } from "vitest";
import { autoConfig, runMatch, type MatchConfig, type Table } from "../index";

const keyOnly = (col = "ID"): MatchConfig => ({
  preset: "missing-rows",
  pairs: [{ a: col, b: col, role: "key" }],
  groups: null,
  rules: [],
  matchThreshold: 0.85,
  reviewThreshold: 0.6,
});

describe("B1/B2: digits-only key evidence", () => {
  it("does not match different emails that share a digit run", () => {
    const a: Table = { name: "a", columns: ["Name", "Email"], rows: [["John Carter", "john1234@gmail.com"], ["Priya Sharma", "priya.s@x.com"]] };
    const b: Table = { name: "b", columns: ["Name", "Email"], rows: [["Mary Jones", "mary1234@yahoo.com"], ["Priya Sharma", "priya.s@x.com"]] };
    const res = runMatch(a, b, autoConfig(a, b, "names"));
    const matched = res.rows.filter((r) => r.bucket === "matched" || r.bucket === "matched_diff" || r.bucket === "review");
    expect(matched.map((r) => `${r.aRows}:${r.bRows}`)).toEqual(["1:1"]);
    expect(res.summary).toMatchObject({ only_a: 1, only_b: 1 });
  });

  it("sends the same number with an incompatible prefix to review, not to matched", () => {
    const res = runMatch({ name: "a", columns: ["ID"], rows: [["PO-5521"]] }, { name: "b", columns: ["ID"], rows: [["GRN-5521"]] }, keyOnly());
    expect(res.rows.map((r) => r.bucket)).toEqual(["review"]);
    expect(res.rows[0].reason).toBe("ID same number, different prefix");
  });

  it("still treats a prefix on one side as the same number", () => {
    const a: Table = { name: "a", columns: ["ID"], rows: [["INV-0012"], ["NEFT/INV1023"], ["X-101"]] };
    const b: Table = { name: "b", columns: ["ID"], rows: [["12"], ["INV-1023"], ["101"]] };
    const res = runMatch(a, b, keyOnly());
    expect(res.summary).toMatchObject({ matched: 3, matched_diff: 0, review: 0 });
    expect(res.rows.every((r) => r.reason === "ID same number")).toBe(true);
  });

  it("matches phone numbers with and without a country code, but not other long numbers with letters", () => {
    const a: Table = { name: "a", columns: ["Phone"], rows: [["+91 98765 43210"], ["ACC9876543211"]] };
    const b: Table = { name: "b", columns: ["Phone"], rows: [["9876543210"], ["REF19876543211"]] };
    const res = runMatch(a, b, keyOnly("Phone"));
    const pairs = res.rows.filter((r) => r.bucket === "matched").map((r) => `${r.aRows}:${r.bRows}`);
    expect(pairs).toEqual(["0:0"]);
  });
});

describe("B3: large inputs", () => {
  it("groups on a 300,000-row file without overflowing the call stack", () => {
    const n = 300_000;
    const a: Table = { name: "a", columns: ["Amount", "Name"], rows: Array.from({ length: n }, (_, i) => [String(100 + (i % 977)), `Name ${i % 50}`]) };
    const b: Table = { name: "b", columns: ["Amount", "Name"], rows: Array.from({ length: 10 }, (_, i) => [String(5000 + i), "Somebody else"]) };
    const config: MatchConfig = {
      preset: "payments-invoices",
      pairs: [
        { a: "Amount", b: "Amount", role: "amount", tolerance: { abs: 1 }, required: true },
        { a: "Name", b: "Name", role: "text", tolerance: { similarity: 0.8 } },
      ],
      groups: { side: "a", maxSize: 3 },
      rules: [],
    };
    const res = runMatch(a, b, config);
    expect(res.summary.rows_a).toBe(n);
    expect(res.rows.reduce((s, r) => s + r.aRows.length, 0)).toBe(n);
  }, 120_000);
});

describe("B4: a name found inside a narration is not a difference", () => {
  it("does not report the customer name as a difference against a bank narration", () => {
    const inv: Table = { name: "inv", columns: ["Invoice No", "Customer", "Amount"], rows: [["INV-1023", "Acme Traders Pvt Ltd", "10,000.00"]] };
    const bank: Table = { name: "bank", columns: ["Narration", "Deposit"], rows: [["NEFT CR-HDFC0001234-ACME TRADERS PVT LTD-INV1023 PAYMENT", "10,000.00"]] };
    const config: MatchConfig = {
      preset: "payments-invoices",
      pairs: [
        { a: "Amount", b: "Deposit", role: "amount", tolerance: { abs: 1 }, required: true },
        { a: "Customer", b: "Narration", role: "text", tolerance: { similarity: 0.8 } },
      ],
      groups: null,
      rules: [],
    };
    const res = runMatch(inv, bank, config);
    expect(res.rows.map((r) => r.bucket)).toEqual(["matched"]);
  });

  it("still reports a misspelt name as a difference", () => {
    const a: Table = { name: "a", columns: ["ID", "Name"], rows: [["1", "Bright Foods"]] };
    const b: Table = { name: "b", columns: ["ID", "Name"], rows: [["1", "Brigt Foods"]] };
    const res = runMatch(a, b, { ...keyOnly(), pairs: [{ a: "ID", b: "ID", role: "key" }, { a: "Name", b: "Name", role: "text" }] });
    expect(res.rows[0].bucket).toBe("matched_diff");
  });
});

describe("B5: a required value that is empty cannot match", () => {
  const inv: Table = { name: "inv", columns: ["Customer", "Date", "Amount"], rows: [["Acme Traders", "2026-04-01", "500.00"]] };
  const bank: Table = {
    name: "bank",
    columns: ["Narration", "Date", "Withdrawal", "Deposit"],
    rows: [
      ["Cash withdrawal for Acme Traders", "2026-04-01", "500.00", ""],
      ["Unrelated", "2026-04-20", "", "999.00"],
    ],
  };
  const config: MatchConfig = {
    preset: "payments-invoices",
    pairs: [
      { a: "Amount", b: "Deposit", role: "amount", tolerance: { abs: 1 }, required: true },
      { a: "Date", b: "Date", role: "date", tolerance: { days: 30 } },
      { a: "Customer", b: "Narration", role: "text", tolerance: { similarity: 0.8 } },
    ],
    groups: null,
    rules: [],
  };
  it("leaves both rows unmatched and says why", () => {
    const res = runMatch(inv, bank, config);
    expect(res.rows.map((r) => r.bucket)).toEqual(["only_a", "only_b", "only_b"]);
    expect(res.rows[1].reason).toContain("Deposit is empty");
  });
});
