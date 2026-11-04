import { describe, expect, it } from "vitest";
import { bigrams, dice, levenshtein, osaDistance, ratio, textSimilarity, type PreparedText } from "../similarity";
import { normalizeText, textTokens } from "../normalize";

const prep = (s: string): PreparedText => {
  const norm = normalizeText(s);
  const tokens = textTokens(norm);
  return { norm, tokens, sorted: tokens.slice().sort().join(" ") };
};

describe("edit distances", () => {
  it("computes Levenshtein distance", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("", "abc")).toBe(3);
    expect(levenshtein("same", "same")).toBe(0);
    expect(levenshtein("flaw", "lawn")).toBe(2);
  });
  it("stops early above the limit", () => {
    expect(levenshtein("abcdefgh", "zzzzzzzz", 2)).toBe(3);
    expect(levenshtein("kitten", "sitting", 3)).toBe(3);
  });
  it("counts a transposition as one edit", () => {
    expect(osaDistance("nair", "nari")).toBe(1);
    expect(levenshtein("nair", "nari")).toBe(2);
    expect(osaDistance("ca", "abc")).toBe(3);
    expect(osaDistance("abcdef", "abcdef")).toBe(0);
  });
  it("agrees with Levenshtein when there are no transpositions", () => {
    const words = ["sharma", "sarma", "shama", "sharmaa", "varma", "kumar", "kumaran"];
    for (const x of words) for (const y of words) expect(osaDistance(x, y)).toBe(levenshtein(x, y));
  });
});

describe("similarity", () => {
  it("scores typo variants highly and different people low", () => {
    expect(ratio("amit nair", "amit nari")).toBeGreaterThan(0.85);
    expect(textSimilarity(prep("Ravi Kumar"), prep("Kumar Ravi"))).toBe(1);
    expect(textSimilarity(prep("Acme Traders Pvt Ltd"), prep("ACME TRADERS"))).toBe(1);
    expect(textSimilarity(prep("Jonathan Smith"), prep("Jonathon Smith"))).toBeGreaterThan(0.9);
    expect(textSimilarity(prep("Anita Shah"), prep("Anil Shah"))).toBeLessThan(0.85);
    expect(textSimilarity(prep("Priya Sharma"), prep("Rahul Verma"))).toBeLessThan(0.5);
  });
  it("forgives extra words when two words are shared", () => {
    expect(textSimilarity(prep("Ravi Kumar Sharma"), prep("Ravi Kumar"))).toBeGreaterThan(0.9);
  });
  it("computes bigram Dice", () => {
    expect(dice(bigrams("night"), bigrams("nacht"))).toBeCloseTo(0.25, 5);
    expect(dice(bigrams("same"), bigrams("same"))).toBe(1);
    expect(dice(bigrams("a"), bigrams("ab"))).toBe(0);
  });
});

describe("names inside longer descriptions", () => {
  const prep = (s: string) => {
    const norm = normalizeText(s);
    const tokens = textTokens(norm);
    return { norm, tokens, sorted: tokens.slice().sort().join(" ") };
  };
  it("finds a misspelt name inside a bank narration", () => {
    expect(textSimilarity(prep("Silver Motors Ltd"), prep("NEFT CR-SBIN0479834-SILVER MOOTORS-INV2089-N4941284104"))).toBeGreaterThan(0.85);
  });
  it("does not find a different name", () => {
    expect(textSimilarity(prep("Golden Motors Ltd"), prep("NEFT CR-SBIN0479834-SILVER MOOTORS-INV2089-N4941284104"))).toBeLessThan(0.8);
  });
  it("ignores a dropped Enterprises suffix", () => {
    expect(textSimilarity(prep("Sunrise National Engineering Enterprises"), prep("UPI/270261113340/SUNRISE NATIONAL ENGINEERING/ybl/2205"))).toBeGreaterThanOrEqual(0.95);
  });
});
