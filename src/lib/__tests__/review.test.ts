import { describe, expect, it } from "vitest";
import { explainLink, runMatch, type MatchConfig, type MatchResult, type Table } from "../engine";
import { countBuckets, decide, decideAll, effectiveRows, link, NO_EDITS, push, undo, unmatch, type History } from "../review";

const a: Table = {
  name: "a",
  columns: ["ID", "Name", "Date", "Amount"],
  rows: [
    ["1", "Acme", "03/04/2026", "100.00"],
    ["2", "Bright", "13/04/2026", "200.00"],
    ["3", "Cobalt", "05/04/2026", "300.00"],
    ["4", "Delta", "06/04/2026", "400.00"],
  ],
};
const b: Table = {
  name: "b",
  columns: ["Ref", "Payer", "Paid", "Amount"],
  rows: [
    ["1", "ACME", "04/04/2026", "100.00"],
    ["", "Brite Foods", "14/04/2026", "250.00"],
    ["X9", "Someone", "20/04/2026", "300.00"],
    ["", "Delta", "07/04/2026", "150.00"],
    ["", "Delta", "07/04/2026", "250.00"],
  ],
};
const config: MatchConfig = {
  preset: "payments-invoices",
  pairs: [
    { a: "ID", b: "Ref", role: "key", bonusOnly: true },
    { a: "Amount", b: "Amount", role: "amount", tolerance: { abs: 1 }, required: true },
    { a: "Date", b: "Paid", role: "date", tolerance: { days: 30 } },
    { a: "Name", b: "Payer", role: "text", tolerance: { similarity: 0.8 } },
  ],
  groups: null,
  rules: [],
};

describe("the edit model", () => {
  const result: MatchResult = runMatch(a, b, config);
  const base = countBuckets(effectiveRows(result, NO_EDITS));

  it("starts from the engine's result unchanged", () => {
    expect(base).toEqual(countBuckets(result.rows));
    expect(base).toMatchObject({ matched: 1, only_a: 3, only_b: 4 });
  });

  it("links leftovers by hand and removes them from the leftovers", () => {
    const e = link(NO_EDITS, { aRows: [3], bRows: [4, 3], reason: "Matched by you", diffs: [], confidence: 0 });
    const rows = effectiveRows(result, e);
    const c = countBuckets(rows);
    expect(c).toMatchObject({ grouped: 1, only_a: 2, only_b: 2 });
    const manual = rows.find((r) => r.ref.kind === "manual")!;
    expect(manual.bRows).toEqual([3, 4]); // sorted
    // Every row is still accounted for exactly once.
    expect(rows.flatMap((r) => r.aRows).sort()).toEqual([0, 1, 2, 3]);
    expect(rows.flatMap((r) => r.bRows).sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it("unmatches an engine match and a manual link", () => {
    const matchedIndex = result.rows.findIndex((r) => r.bucket === "matched");
    let e = unmatch(NO_EDITS, { kind: "result", index: matchedIndex });
    expect(countBuckets(effectiveRows(result, e))).toMatchObject({ matched: 0, only_a: 4, only_b: 5 });
    expect(effectiveRows(result, e).filter((r) => r.reason === "Unmatched by you")).toHaveLength(2);
    e = link(e, { aRows: [0], bRows: [0], reason: "Matched by you", diffs: [], confidence: 1 });
    expect(countBuckets(effectiveRows(result, e)).matched).toBe(1);
    e = unmatch(e, { kind: "manual", index: 0 });
    expect(countBuckets(effectiveRows(result, e)).matched).toBe(0);
  });

  it("applies review decisions, one at a time or in bulk", () => {
    const fake: MatchResult = {
      ...result,
      rows: [
        { bucket: "review", aRows: [0], bRows: [0], confidence: 0.75, diffs: [], reason: "x" },
        { bucket: "review", aRows: [1], bRows: [1], confidence: 0.65, diffs: [], reason: "y" },
      ],
    };
    expect(countBuckets(effectiveRows(fake, decide(NO_EDITS, 0, "accepted")))).toMatchObject({ matched: 1, review: 1 });
    expect(countBuckets(effectiveRows(fake, decide(NO_EDITS, 1, "rejected")))).toMatchObject({ review: 1, only_a: 1, only_b: 1 });
    expect(countBuckets(effectiveRows(fake, decideAll(NO_EDITS, fake, 0.7, false)))).toMatchObject({ matched: 1, review: 1 });
    expect(countBuckets(effectiveRows(fake, decideAll(NO_EDITS, fake, 0.7, true)))).toMatchObject({ matched: 1, review: 0, only_a: 1 });
    // Unmatching an accepted review pair just takes the decision back.
    expect(countBuckets(effectiveRows(fake, unmatch(decide(NO_EDITS, 0, "accepted"), { kind: "result", index: 0 })))).toMatchObject({ review: 2 });
  });

  it("undoes changes in order", () => {
    let h: History = { past: [], present: NO_EDITS };
    h = push(h, decide(h.present, 0, "accepted"));
    h = push(h, unmatch(h.present, { kind: "result", index: 1 }));
    expect(h.past).toHaveLength(2);
    h = undo(h);
    expect(h.present.unmatched.size).toBe(0);
    expect(h.present.decisions.get(0)).toBe("accepted");
    h = undo(undo(h));
    expect(h.present).toBe(NO_EDITS);
  });
});

describe("explaining a manual link", () => {
  it("describes one-to-one links with the engine's words and differences", () => {
    const x = explainLink(a, b, config, [1], [1]);
    expect(x.reason).toMatch(/^Matched by you · amount differs by 50\.00 · date \+1 day · Name \d+% similar$/);
    expect(x.diffs.map((d) => d.column)).toEqual(["Amount", "Name ↔ Payer"]);
    expect(x.confidence).toBe(0); // the required amount disagrees, so the engine would never pair them
  });
  it("reads ambiguous dates the way the full column does", () => {
    // Row 0 alone ("03/04/2026") is ambiguous; the column has "13/04/2026", so it is day-first.
    const x = explainLink(a, b, config, [0], [0]);
    expect(x.reason).toContain("date +1 day");
    expect(x.confidence).toBeGreaterThan(0.9);
  });
  it("totals several rows", () => {
    expect(explainLink(a, b, config, [3], [3, 4]).reason).toBe("Matched by you · 1 row in A with 2 in B · totals equal (400.00)");
    expect(explainLink(a, b, config, [2, 3], [2]).reason).toBe("Matched by you · 2 rows in A with 1 in B · totals 700.00 and 300.00, difference 400.00");
  });
});
