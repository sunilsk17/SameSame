import { describe, expect, it } from "vitest";
import { assignOneToOne, hungarian, type Edge } from "../assign";
import { findSmallSubsetInLargePool, findSubset } from "../subsetSum";

describe("hungarian", () => {
  it("finds the minimum-cost assignment", () => {
    const cost = [
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ];
    const ans = hungarian(cost, 3, 3);
    const total = ans.reduce((s, j, i) => s + cost[i][j], 0);
    expect(total).toBe(5);
  });
  it("handles rectangular matrices", () => {
    const ans = hungarian([[5, 1, 9, 9]], 1, 4);
    expect(ans).toEqual([1]);
  });
});

describe("assignOneToOne", () => {
  const e = (a: number, b: number, score: number): Edge => ({ a, b, score, tie: 0 });
  it("prefers the assignment with the higher total over greedy", () => {
    // Greedy would take A0-B0 (0.99) and leave A1 unmatched.
    const chosen = assignOneToOne([e(0, 0, 0.99), e(0, 1, 0.9), e(1, 0, 0.9)]);
    expect(chosen.map((x) => [x.a, x.b])).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });
  it("keeps the best edge of a star", () => {
    expect(assignOneToOne([e(0, 0, 0.7), e(0, 1, 0.9), e(0, 2, 0.8)]).map((x) => x.b)).toEqual([1]);
  });
  it("is deterministic under input order", () => {
    const edges = [e(0, 0, 0.9), e(1, 0, 0.9), e(1, 1, 0.9), e(2, 1, 0.9), e(2, 2, 0.95)];
    const x = assignOneToOne(edges).map((v) => `${v.a}-${v.b}`);
    const y = assignOneToOne(edges.slice().reverse()).map((v) => `${v.a}-${v.b}`);
    expect(x).toEqual(y);
  });
  it("never uses a row twice", () => {
    const edges: Edge[] = [];
    for (let a = 0; a < 60; a++) for (let b = 0; b < 60; b++) if ((a * 7 + b * 3) % 5 === 0) edges.push(e(a, b, 0.6 + ((a + b) % 10) / 30));
    const chosen = assignOneToOne(edges);
    expect(new Set(chosen.map((x) => x.a)).size).toBe(chosen.length);
    expect(new Set(chosen.map((x) => x.b)).size).toBe(chosen.length);
  });
});

describe("subset search", () => {
  const pool = (cents: number[]) => cents.map((c, i) => ({ index: i, cents: c, rank: i }));
  it("finds an exact pair and triple", () => {
    expect(findSubset(pool([100, 250, 400, 75]), 350, 0, 2, 5)?.indexes).toEqual([0, 1]);
    expect(findSubset(pool([100, 250, 400, 75]), 425, 0, 2, 5)?.indexes).toEqual([0, 1, 3]);
  });
  it("respects tolerance and size limits", () => {
    expect(findSubset(pool([100, 250]), 351, 0, 2, 5)).toBeNull();
    expect(findSubset(pool([100, 250]), 351, 1, 2, 5)?.diff).toBe(1);
    expect(findSubset(pool([100, 100, 100]), 300, 0, 2, 2)).toBeNull();
  });
  it("prefers fewer rows when the difference ties", () => {
    expect(findSubset(pool([300, 100, 200]), 300, 0, 2, 5)?.indexes).toEqual([1, 2]);
    expect(findSubset(pool([150, 150, 100, 200]), 300, 0, 2, 5)?.indexes.length).toBe(2);
  });
  it("searches pairs and triples in large pools", () => {
    const big = pool(Array.from({ length: 120 }, (_, i) => 1000 + i * 7));
    const found = findSmallSubsetInLargePool(big, 1000 + 5 * 7 + 1000 + 90 * 7, 0, 5);
    expect(found?.indexes.length).toBe(2);
    const sum = found!.indexes.reduce((s, i) => s + big[i].cents, 0);
    expect(sum).toBe(1000 + 5 * 7 + 1000 + 90 * 7);
  });
});
