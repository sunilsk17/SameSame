import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { autoConfig, runMatch, type MatchConfig, type MatchResult, type Table } from "../index";

const invoices: Table = {
  name: "invoices",
  columns: ["Invoice No", "Customer", "Date", "Amount"],
  rows: [
    ["INV-1", "Acme Traders Pvt Ltd", "01/04/2026", "10,000.00"], // 0 exact, with reference
    ["INV-2", "Bright Foods", "02/04/2026", "5,000.00"], //          1 \ one payment covers
    ["INV-3", "Bright Foods", "03/04/2026", "2,500.00"], //          2 / these two
    ["INV-4", "Lotus Pharma", "04/04/2026", "8,000.00"], //          3 paid in two instalments
    ["INV-5", "Delta Motors", "05/04/2026", "7,777.00"], //          4 unpaid
    ["INV-6", "Nova Studios", "06/04/2026", "1,234.56"], //          5 short by 40 paise, no ref
  ],
};
const payments: Table = {
  name: "payments",
  columns: ["Paid On", "Payer", "Amount", "Reference"],
  rows: [
    ["10-Apr-2026", "ACME TRADERS", "10000", "INV-1"], //            0
    ["12-Apr-2026", "Bright Foods Ltd", "7500.00", ""], //          1
    ["08-Apr-2026", "Lotus Pharma", "3000", "Inv 4"], //             2
    ["20-Apr-2026", "Lotus Pharma", "5000", "INV-4"], //             3
    ["09-Apr-2026", "Unknown Person", "999.00", "UTR123456789"], //  4
    ["07-Apr-2026", "Nova Studio", "1234.16", ""], //                5
  ],
};

const pairsOf = (res: MatchResult, buckets: string[]) =>
  res.rows.filter((r) => buckets.includes(r.bucket)).map((r) => `${r.aRows.join("+")}:${r.bRows.join("+")}`).sort();

describe("payments to invoices", () => {
  const config = autoConfig(invoices, payments, "payments-invoices");
  const res = runMatch(invoices, payments, config);

  it("suggests sensible column pairs", () => {
    expect(config.pairs.map((p) => `${p.a}|${p.b}|${p.role}`)).toEqual([
      "Invoice No|Reference|key",
      "Amount|Amount|amount",
      "Date|Paid On|date",
      "Customer|Payer|text",
    ]);
  });
  it("pairs exact and near-exact payments", () => {
    expect(pairsOf(res, ["matched", "matched_diff"])).toEqual(["0:0", "5:5"]);
  });
  it("finds one payment covering two invoices and an invoice paid twice", () => {
    expect(pairsOf(res, ["grouped"])).toEqual(["1+2:1", "3:2+3"]);
  });
  it("leaves the unpaid invoice and the unknown payment unmatched", () => {
    expect(pairsOf(res, ["only_a"])).toEqual(["4:"]);
    expect(pairsOf(res, ["only_b"])).toEqual([":4"]);
  });
  it("explains decisions and reports differences", () => {
    const short = res.rows.find((r) => r.aRows[0] === 5)!;
    expect(short.bucket).toBe("matched_diff");
    expect(short.reason).toContain("amount differs by 0.40");
    expect(short.diffs.map((d) => d.column)).toContain("Amount");
    const group = res.rows.find((r) => r.bucket === "grouped" && r.bRows.length === 1)!;
    expect(group.reason).toContain("2 rows in A add up to 7,500.00 (exact)");
    expect(res.summary).toMatchObject({ grouped: 2, only_a: 1, only_b: 1, rows_a: 6, rows_b: 6 });
  });
});

describe("compare two versions", () => {
  const cols = ["ID", "Name", "Status"];
  const v1: Table = { name: "v1", columns: cols, rows: [["E1", "Asha", "Active"], ["E2", "Bala", "Active"], ["E3", "Chen", "Active"]] };
  const v2: Table = { name: "v2", columns: cols, rows: [["E3", "Chen", "Inactive"], ["E1", "Asha", "Active"], ["E4", "Dev", "Active"]] };
  const res = runMatch(v1, v2, autoConfig(v1, v2, "versions"));
  it("lines rows up by key and lists changed cells", () => {
    expect(pairsOf(res, ["matched"])).toEqual(["0:1"]);
    const changed = res.rows.find((r) => r.bucket === "matched_diff")!;
    expect(changed.aRows).toEqual([2]);
    expect(changed.diffs).toEqual([{ column: "Status", a: "Active", b: "Inactive" }]);
    expect(pairsOf(res, ["only_a"])).toEqual(["1:"]);
    expect(pairsOf(res, ["only_b"])).toEqual([":2"]);
  });
});

describe("rules, warnings and edge cases", () => {
  const a: Table = { name: "a", columns: ["Code", "Note"], rows: [["X-101", "ok"], ["X-102", "test row"], ["X-103", "ok"], [null, null]] };
  const b: Table = { name: "b", columns: ["Code"], rows: [["101"], ["102"], ["103"]] };
  const base: MatchConfig = { preset: "missing-rows", pairs: [{ a: "Code", b: "Code", role: "key" }], groups: null, rules: [] };

  it("matches keys by their digits", () => {
    // "X-101" vs "101": same number, written differently, so not reported as a difference.
    expect(runMatch(a, b, base).summary).toMatchObject({ matched: 3, matched_diff: 0 });
  });
  it("strips prefixes and ignores rows", () => {
    const res = runMatch(a, b, {
      ...base,
      rules: [
        { kind: "stripPrefix", side: "a", column: "Code", prefix: "x-" },
        { kind: "ignoreIfContains", side: "a", column: "Note", value: "TEST" },
      ],
    });
    expect(res.summary).toMatchObject({ matched: 2, ignored_a: 2, only_b: 1 });
    expect(res.rows.find((r) => r.bucket === "matched")!.reason).toBe("Code equal");
  });
  it("warns about missing columns and empty setups", () => {
    const res = runMatch(a, b, { ...base, pairs: [{ a: "Nope", b: "Code", role: "key" }] });
    expect(res.warnings.join(" ")).toMatch(/not found/);
    expect(res.summary.only_a).toBe(3);
  });
  it("handles empty tables", () => {
    const empty: Table = { name: "e", columns: ["Code"], rows: [] };
    expect(runMatch(empty, empty, base).rows).toEqual([]);
  });
});

describe("learned fee ratio", () => {
  const orders: Table = { name: "o", columns: ["Order ID", "Order Date", "Amount"], rows: [] };
  const payouts: Table = { name: "p", columns: ["Order Ref", "Settled", "Net"], rows: [] };
  for (let i = 0; i < 40; i++) {
    const amt = 1000 + i * 37.5;
    orders.rows.push([`ORD-${i}`, `2026-04-${String(1 + (i % 25)).padStart(2, "0")}`, amt.toFixed(2)]);
    payouts.rows.push([i < 30 ? `ORD-${i}` : "", `${String(2 + (i % 25)).padStart(2, "0")}/04/2026`, (amt * 0.97).toFixed(2)]);
  }
  it("learns the 3% deduction from keyed rows and applies it to the rest", () => {
    const res = runMatch(orders, payouts, autoConfig(orders, payouts, "payouts-orders"));
    expect(res.notes[0]).toMatch(/97\.00% of Amount/);
    // Once the fee is explained, every pair is a clean match; a missing reference is not a conflict.
    expect(res.summary).toMatchObject({ matched: 40, matched_diff: 0 });
    const unkeyed = res.rows.find((r) => r.aRows[0] === 35)!;
    expect(unkeyed.bRows).toEqual([35]);
    expect(unkeyed.reason).toContain("after the usual 3.00% deduction");
  });
});

describe("properties", () => {
  const people = ["Priya Sharma", "Rahul Verma", "Anita Shah", "Anil Shah", "Kavya Nair", "Arjun Rao", "Meera Iyer", "Vikram Singh"];
  const tableOf = (names: string[]): Table => ({ name: "t", columns: ["Name"], rows: names.map((n) => [n]) });
  const cfg = (a: Table, b: Table) => autoConfig(a, b, "names");
  const matchedNames = (a: Table, b: Table, res: MatchResult) =>
    res.rows
      .filter((r) => r.bucket === "matched" || r.bucket === "matched_diff")
      .map((r) => `${a.rows[r.aRows[0]][0]}=${b.rows[r.bRows[0]][0]}`)
      .sort();

  it("is deterministic", () => {
    const a = tableOf(people), b = tableOf(people.slice().reverse());
    const c = cfg(a, b);
    expect(JSON.stringify(runMatch(a, b, c).rows)).toBe(JSON.stringify(runMatch(a, b, c).rows));
  });

  it("does not depend on row order", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(people, { minLength: 3 }), fc.shuffledSubarray(people, { minLength: 3 }), (xs, ys) => {
        const a = tableOf(xs), b = tableOf(ys);
        const c: MatchConfig = { preset: "names", pairs: [{ a: "Name", b: "Name", role: "text", tolerance: { similarity: 0.85 } }], groups: null, rules: [] };
        const base = matchedNames(a, b, runMatch(a, b, c));
        const b2 = tableOf(ys.slice().reverse());
        expect(matchedNames(a, b2, runMatch(a, b2, c))).toEqual(base);
      }),
      { numRuns: 60 },
    );
  });

  it("mirrors when A and B are swapped", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(people, { minLength: 2 }), fc.shuffledSubarray(people, { minLength: 2 }), (xs, ys) => {
        const a = tableOf(xs), b = tableOf(ys);
        const c: MatchConfig = { preset: "names", pairs: [{ a: "Name", b: "Name", role: "text", tolerance: { similarity: 0.85 } }], groups: null, rules: [] };
        const ab = matchedNames(a, b, runMatch(a, b, c));
        const ba = matchedNames(b, a, runMatch(b, a, c)).map((s) => s.split("=").reverse().join("=")).sort();
        expect(ba).toEqual(ab);
      }),
      { numRuns: 60 },
    );
  });

  it("accounts for every row exactly once and keeps groups within tolerance", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 25 }),
        fc.array(fc.integer({ min: 1, max: 80 }), { minLength: 1, maxLength: 25 }),
        (xs, ys) => {
          const a: Table = { name: "a", columns: ["Amount", "Date"], rows: xs.map((x) => [x * 100, "2026-04-01"]) };
          const b: Table = { name: "b", columns: ["Amount", "Date"], rows: ys.map((y) => [y * 100, "2026-04-03"]) };
          const c: MatchConfig = {
            preset: "payments-invoices",
            pairs: [
              { a: "Amount", b: "Amount", role: "amount", tolerance: { abs: 1 }, required: true },
              { a: "Date", b: "Date", role: "date", tolerance: { days: 10 } },
            ],
            groups: { side: "both", maxSize: 4 },
            rules: [],
          };
          const res = runMatch(a, b, c);
          const seenA = res.rows.flatMap((r) => r.aRows).sort((p, q) => p - q);
          const seenB = res.rows.flatMap((r) => r.bRows).sort((p, q) => p - q);
          expect(seenA).toEqual(xs.map((_, i) => i));
          expect(seenB).toEqual(ys.map((_, i) => i));
          for (const r of res.rows.filter((x) => x.bucket === "grouped")) {
            const sa = r.aRows.reduce((s, i) => s + xs[i], 0);
            const sb = r.bRows.reduce((s, i) => s + ys[i], 0);
            expect(Math.abs(sa - sb) * 100).toBeLessThanOrEqual(100);
          }
        },
      ),
      { numRuns: 80 },
    );
  });
});
