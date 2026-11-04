import { describe, expect, it } from "vitest";
import {
  cellToString,
  dayToIso,
  inferDateOrder,
  keyDigits,
  normalizeKey,
  normalizeText,
  parseAmount,
  parseDate,
  textTokens,
} from "../normalize";
import { isFreeText, keyParts, keyRelation } from "../normalize";

const iso = (v: Parameters<typeof parseDate>[0], order?: Parameters<typeof parseDate>[1]) => {
  const d = parseDate(v, order);
  return d === null ? null : dayToIso(d);
};

describe("parseAmount", () => {
  it.each([
    ["1,234.56", 1234.56],
    ["1,23,456.78", 123456.78],
    ["1.234,56", 1234.56],
    ["1.234.567", 1234567],
    ["12,5", 12.5],
    ["1,234", 1234],
    ["(1,234.00)", -1234],
    ["1,234.00-", -1234],
    ["-500", -500],
    ["+500", 500],
    ["₹500/-", 500],
    ["Rs. 2,500", 2500],
    ["INR 1,00,000", 100000],
    ["$ 99.99", 99.99],
    ["€1.299,00", 1299],
    ["1,200 Dr", -1200],
    ["1,200 Cr", 1200],
    ["1'234.50", 1234.5],
    [42, 42],
    [0, 0],
  ])("parses %s", (input, expected) => {
    expect(parseAmount(input)).toBeCloseTo(expected as number, 6);
  });

  it.each([["INV-123"], ["abc"], [""], [null], ["2026-01-05"], ["12/03/2026"], [true]])("rejects %s", (input) => {
    expect(parseAmount(input as never)).toBeNull();
  });
});

describe("parseDate", () => {
  it("reads ISO dates", () => {
    expect(iso("2026-01-05")).toBe("2026-01-05");
    expect(iso("2026/1/5")).toBe("2026-01-05");
    expect(iso("2026-01-05T10:30:00Z")).toBe("2026-01-05");
  });
  it("defaults ambiguous numeric dates to day-first", () => {
    expect(iso("05/01/2026")).toBe("2026-01-05");
    expect(iso("05/01/2026", "mdy")).toBe("2026-05-01");
  });
  it("resolves unambiguous dates regardless of the hint", () => {
    expect(iso("12/31/2026", "dmy")).toBe("2026-12-31");
    expect(iso("31/12/2026", "mdy")).toBe("2026-12-31");
  });
  it("reads month names and two-digit years", () => {
    expect(iso("05-Jan-2026")).toBe("2026-01-05");
    expect(iso("5 January 2026")).toBe("2026-01-05");
    expect(iso("Jan 5, 2026")).toBe("2026-01-05");
    expect(iso("05-Jan-26")).toBe("2026-01-05");
    expect(iso("5.1.26")).toBe("2026-01-05");
  });
  it("reads Date objects, Excel serials and yyyymmdd", () => {
    expect(iso(new Date(Date.UTC(2026, 0, 5)))).toBe("2026-01-05");
    expect(iso(new Date(Date.UTC(2026, 0, 4, 18, 30)))).toBe("2026-01-05"); // IST midnight stored as UTC
    expect(iso(46027)).toBe("2026-01-05");
    expect(iso(20260105)).toBe("2026-01-05");
    expect(iso("20260105")).toBe("2026-01-05");
  });
  it("rejects invalid dates", () => {
    expect(iso("31/02/2026")).toBeNull();
    expect(iso("hello")).toBeNull();
    expect(iso("13/13/2026")).toBeNull();
    expect(iso(1234.5)).toBeNull();
  });
});

describe("inferDateOrder", () => {
  it("detects day-first and month-first columns", () => {
    expect(inferDateOrder(["01/02/2026", "25/02/2026"])).toBe("dmy");
    expect(inferDateOrder(["01/02/2026", "02/25/2026"])).toBe("mdy");
    expect(inferDateOrder(["2026-01-02"])).toBe("ymd");
    expect(inferDateOrder(["01/02/2026", "03/04/2026"])).toBeNull();
  });
});

describe("text and keys", () => {
  it("normalizes text", () => {
    expect(normalizeText("  M/s. Acmé  Traders & Co. ")).toBe("acme traders and co");
    expect(textTokens(normalizeText("Acme Traders Pvt Ltd"))).toEqual(["acme", "traders"]);
    expect(textTokens(normalizeText("The Ltd"))).toEqual(["the", "ltd"]);
  });
  it("normalizes keys", () => {
    expect(normalizeKey(" inv-0012 ")).toBe("INV0012");
    expect(normalizeKey(1023)).toBe("1023");
    expect(keyDigits("INV-0012")).toBe("12");
    expect(cellToString(null)).toBe("");
    expect(cellToString(new Date(Date.UTC(2026, 0, 5)))).toBe("2026-01-05");
  });
});

describe("keyRelation", () => {
  const rel = (x: string, y: string) => keyRelation(keyParts(x), keyParts(y));
  it.each([
    ["inv-12", "INV 12", "equal"],
    ["INV-0012", "12", "close"],
    ["NEFT/INV1023", "INV-1023", "close"],
    ["X-101", "101", "close"],
    ["+91 98765 43210", "9876543210", "close"],
    ["PO-5521", "GRN-5521", "weak"],
    ["john1234@gmail.com", "mary1234@yahoo.com", "different"],
    ["A@x.com", "a@X.com", "equal"],
    ["12", "B-12", "different"], // two digits on both sides is too little to go on
    ["ACC9876543211", "REF19876543211", "different"],
    ["", "INV-1", "missing"],
  ])("%s vs %s is %s", (x, y, expected) => {
    expect(rel(x, y)).toBe(expected);
    expect(rel(y, x)).toBe(expected);
  });
});

describe("isFreeText", () => {
  it.each([
    ["407-3608243-6410245", false],
    ["INV/2026-27/001", false],
    ["INV 1023", false],
    ["NEFT/INV1023", false],
    ["Bills 1001,1002,1003", true],
    ["UPI/612345678901/BRIGHT FOODS/okaxis/INV 1024", true],
    ["UPI/612345678901/BRIGHTFOODS/okaxis", true],
    ["NEFT CR-HDFC0001234-ACME TRADERS-INV1023", true],
  ])("%s → %s", (v, expected) => expect(isFreeText(v)).toBe(expected));
});
