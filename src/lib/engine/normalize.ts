import type { Cell, DateOrder } from "./types";

const DAY_MS = 86_400_000;

/** Render any cell as a trimmed string ("" for empty). */
export function cellToString(v: Cell): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return "";
    return dayToIso(dateToDay(v));
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "";
    return Number.isInteger(v) ? String(v) : String(v);
  }
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return String(v).trim();
}

export function isEmpty(v: Cell): boolean {
  return cellToString(v) === "";
}

// ---------------------------------------------------------------- text

const STOPWORDS = new Set([
  "the", "and", "of", "ltd", "limited", "pvt", "private", "inc", "incorporated", "llc", "llp",
  "co", "corp", "corporation", "company", "plc", "gmbh", "mr", "mrs", "ms", "miss", "dr", "shri", "smt",
  // Often dropped or cut short by banks and gateways: "Ganesh Textiles Enterprises" → "GANESH TEXTILES ENT".
  "enterprises", "enterprise", "ent",
]);

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function normalizeText(v: Cell): string {
  let s = cellToString(v);
  if (!s) return "";
  s = s.replace(/\bm\/s\.?\s*/gi, " "); // "M/s Acme Traders" (Messrs) is common in India
  s = s.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  s = s.toLowerCase().replace(/&/g, " and ");
  s = s.replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  return s;
}

/** Meaningful tokens: normalized words minus legal suffixes and honorifics. */
export function textTokens(norm: string): string[] {
  if (!norm) return [];
  const out = norm.split(" ").filter((t) => t && !STOPWORDS.has(t));
  return out.length ? out : norm.split(" ");
}

// ---------------------------------------------------------------- keys

/** Identifier form: uppercase alphanumerics only. "inv-0012 " -> "INV0012". */
export function normalizeKey(v: Cell): string {
  const s = cellToString(v);
  if (!s) return "";
  return s.normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Digits of a key without leading zeros. "INV-0012" -> "12". */
export function keyDigits(v: Cell): string {
  const d = cellToString(v).replace(/\D+/g, "").replace(/^0+/, "");
  return d;
}

/** Everything the engine needs to compare two identifiers, computed once per cell. */
export interface KeyParts {
  /** normalizeKey form: "INV0012". */
  key: string;
  /** Digits without leading zeros: "12". */
  digits: string;
  /** Number of digits including leading zeros: 4 for "INV-0012". */
  rawDigits: number;
  /** Letters only, uppercase: "INV". */
  letters: string;
  /** Looks like an email address. Emails are compared whole, never by their digits. */
  email: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function keyParts(v: Cell): KeyParts {
  const s = cellToString(v);
  const key = normalizeKey(s);
  const raw = s.replace(/\D+/g, "");
  return {
    key,
    digits: raw.replace(/^0+/, ""),
    rawDigits: raw.length,
    letters: key.replace(/\p{N}+/gu, ""),
    email: EMAIL.test(s),
  };
}

/**
 * How two identifiers relate:
 * - equal:     same after removing case, spaces and punctuation ("inv-12" = "INV 12")
 * - close:     the same number written differently ("INV-0012" = "12", "NEFT/INV1023" = "INV-1023",
 *              "+91 98765 43210" = "9876543210")
 * - weak:      the same number under an incompatible prefix ("PO-5521" vs "GRN-5521"); worth a look, not a match
 * - different: anything else, including two emails that happen to share digits
 * - missing:   one side is empty
 */
export type KeyRelation = "equal" | "close" | "weak" | "different" | "missing";

export function keyRelation(x: KeyParts, y: KeyParts): KeyRelation {
  if (!x.key || !y.key) return "missing";
  if (x.key === y.key) return "equal";
  if (x.email || y.email) return "different";
  const dx = x.digits, dy = y.digits;
  if (dx && dx === dy && (x.rawDigits >= 3 || y.rawDigits >= 3)) {
    const lx = x.letters, ly = y.letters;
    // A prefix on one side only, or one prefix inside the other (NEFTINV vs INV), is the same reference.
    if (!lx || !ly || lx.includes(ly) || ly.includes(lx)) return "close";
    return "weak";
  }
  // Phone numbers with and without a country code: digits only, compare the last 10.
  if (!x.letters && !y.letters && dx.length >= 10 && dy.length >= 10 && dx.length <= 15 && dy.length <= 15 && dx.slice(-10) === dy.slice(-10)) {
    return "close";
  }
  return "different";
}

/** A reference-like token found in free text, split into letters and digits (no leading zeros). */
export interface RefToken {
  letters: string;
  digits: string;
  /** Digit count including leading zeros. */
  raw: number;
}

/** Number of letter/digit runs in a value: "INV 1023" = 2, "NEFT CR-ACME-INV1023" = 4. */
export function partCount(v: Cell): number {
  const s = cellToString(v);
  if (!s) return 0;
  return s.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length;
}

/**
 * Free text (a narration, a description, "Bills 1001,1002") rather than one identifier.
 * Hyphenated or slashed IDs ("407-3608243-6410245", "INV/2026-27/001") are identifiers:
 * free text has 3+ parts and either spaces or at least two words of three or more letters.
 */
export function isFreeText(v: Cell): boolean {
  const s = cellToString(v);
  if (!s) return false;
  const parts = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (parts.length < 3) return false;
  if (/\s/.test(s)) return true;
  return parts.filter((p) => /\p{L}{3,}/u.test(p)).length >= 2;
}

/**
 * Reference-like tokens in free text such as a bank narration:
 * "NEFT CR-HDFC0001234-ACME-INV 1023" → HDFC/1234, INV/1023, 1023.
 * A word made only of letters is joined to a number that follows it ("INV 1023" → INV/1023),
 * and the number is also kept on its own. Only tokens with at least two digits are kept.
 */
export function refTokens(v: Cell): RefToken[] {
  const parts = cellToString(v).normalize("NFKC").toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out: RefToken[] = [];
  const add = (letters: string, rawDigits: string) => {
    if (rawDigits.length < 2) return;
    out.push({ letters, digits: rawDigits.replace(/^0+/, ""), raw: rawDigits.length });
  };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const d = p.replace(/\D+/g, "");
    const l = p.replace(/\p{N}+/gu, "");
    add(l, d);
    if (d === p && i > 0) {
      const prev = parts[i - 1];
      if (!/\p{N}/u.test(prev)) add(prev, d); // "INV" "1023" → INV/1023
    }
  }
  return out;
}

/**
 * True when identifier `x` appears among `tokens` taken from another value's text.
 * Guards against false hits from the other numbers in a narration:
 * - same letters and same number: always ("INV-0012" in "... INV 12 ...")
 * - otherwise the number needs 3+ digits (4+ including leading zeros), and either the token is
 *   a bare number ("Bills 1001,1002"), or both have letters and one prefix contains the other.
 *   A bare-number key never matches inside a lettered token, so "1234" is not found in the
 *   IFSC code "HDFC0001234" or in a masked account "XXXX1234".
 */
export function refFound(x: KeyParts, tokens: RefToken[]): boolean {
  if (!x.digits || x.email) return false;
  for (const t of tokens) {
    if (t.digits !== x.digits) continue;
    if (x.letters && t.letters === x.letters) return true;
    if (x.digits.length < 3 || Math.max(x.rawDigits, t.raw) < 4) continue;
    if (!t.letters) return true;
    if (x.letters && (t.letters.includes(x.letters) || x.letters.includes(t.letters))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- amounts

const CURRENCY = /(rs\.?|inr|usd|eur|gbp|aud|cad|sgd|aed|jpy|chf|₹|\$|€|£|¥)/gi;

/**
 * Parse money-like values. Handles 1,234.56 / 1,23,456.78 (Indian grouping) /
 * 1.234,56 (decimal comma) / (1,234.00) / 1,234.00- / 500/- / "1,200 Dr".
 * Returns null for anything that is not clearly a number (e.g. "INV-123").
 */
export function parseAmount(v: Cell): number | null {
  if (v === null || v === undefined || typeof v === "boolean" || v instanceof Date) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/\/-$/, "");
  const drcr = s.match(/\s*\b(dr|cr)\.?$/i);
  if (drcr) {
    if (drcr[1].toLowerCase() === "dr") negative = !negative;
    s = s.slice(0, drcr.index);
  }
  s = s.replace(CURRENCY, "").replace(/[\s '’]/g, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (!s || !/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    // Both present: whichever comes last is the decimal separator.
    normalized = lastDot > lastComma ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    const parts = s.split(",");
    const tail = parts[parts.length - 1];
    const groupingOk = parts.slice(1).every((p) => p.length === 2 || p.length === 3) && tail.length === 3;
    if (groupingOk) normalized = parts.join("");
    else if (parts.length === 2 && tail.length >= 1 && tail.length <= 2) normalized = parts[0] + "." + tail;
    else return null;
  } else if (lastDot >= 0) {
    const parts = s.split(".");
    if (parts.length === 2) normalized = s;
    else if (parts.slice(1).every((p) => p.length === 3)) normalized = parts.join("");
    else return null;
  } else {
    normalized = s;
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** Amount in integer minor units (cents/paise) to avoid floating-point drift. */
export function toCents(n: number): number {
  return Math.round(n * 100);
}

export function formatAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const units = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${units.toLocaleString("en-US")}.${frac}`;
}

// ---------------------------------------------------------------- dates

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export function dateToDay(d: Date): number {
  // Spreadsheet dates are calendar days. Round to the nearest midnight so a value stored
  // as local midnight in a UTC+ timezone (e.g. 18:30Z for IST) still lands on the right day.
  return Math.round(d.getTime() / DAY_MS);
}

export function dayToIso(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function ymdToDay(y: number, m: number, d: number): number | null {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const t = Date.UTC(y, m - 1, d);
  const check = new Date(t);
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return t / DAY_MS;
}

const NUMERIC_DATE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:[T\s,].*)?$/;
const ISO_DATE = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/;
const DAY_MONTH_NAME = /^(\d{1,2})(?:st|nd|rd|th)?[-\s/.]*([a-z]{3,9})\.?[-\s/.,]*(\d{2}|\d{4})\b/i;
const MONTH_NAME_DAY = /^([a-z]{3,9})\.?[-\s/.]*(\d{1,2})(?:st|nd|rd|th)?,?[-\s/.]+(\d{4})\b/i;

/**
 * Parse a date into a day number (days since 1970-01-01, UTC).
 * `order` decides how 03/04/2026 is read; "auto" falls back to day-first.
 */
export function parseDate(v: Cell, order: DateOrder = "auto"): number | null {
  if (v === null || v === undefined || typeof v === "boolean") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : dateToDay(v);
  if (typeof v === "number") {
    if (Number.isInteger(v) && v >= 19000101 && v <= 22001231) {
      return ymdToDay(Math.floor(v / 10000), Math.floor((v % 10000) / 100), v % 100);
    }
    // Excel serial dates (1952..2119). Only meaningful for columns known to be dates.
    if (v >= 19000 && v <= 80000) return Math.floor(v) - 25569;
    return null;
  }
  const s = String(v).trim();
  if (!s) return null;
  let m = s.match(ISO_DATE);
  if (m) return ymdToDay(+m[1], +m[2], +m[3]);
  m = s.match(NUMERIC_DATE);
  if (m) {
    const p1 = +m[1], p2 = +m[2], y = +m[3];
    let resolved = order === "auto" || order === "ymd" ? (p2 > 12 && p1 <= 12 ? "mdy" : "dmy") : order;
    if (resolved === "dmy" && p2 > 12 && p1 <= 12) resolved = "mdy";
    if (resolved === "mdy" && p1 > 12 && p2 <= 12) resolved = "dmy";
    return resolved === "mdy" ? ymdToDay(y, p1, p2) : ymdToDay(y, p2, p1);
  }
  if (/^\d{8}$/.test(s)) return ymdToDay(+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8));
  m = s.match(DAY_MONTH_NAME);
  if (m && MONTHS[m[2].toLowerCase()]) return ymdToDay(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = s.match(MONTH_NAME_DAY);
  if (m && MONTHS[m[1].toLowerCase()]) return ymdToDay(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  return null;
}

/**
 * Look at numeric dates like 03/04/2026 and decide whether the column is day-first or
 * month-first. Returns null when every value is ambiguous (both parts ≤ 12).
 */
export function inferDateOrder(values: Cell[]): Exclude<DateOrder, "auto"> | null {
  let dmy = 0, mdy = 0, iso = 0;
  for (const v of values) {
    if (typeof v !== "string") continue;
    const s = v.trim();
    if (ISO_DATE.test(s)) {
      iso++;
      continue;
    }
    const m = s.match(NUMERIC_DATE);
    if (!m) continue;
    const p1 = +m[1], p2 = +m[2];
    if (p1 > 12 && p2 <= 12) dmy++;
    else if (p2 > 12 && p1 <= 12) mdy++;
  }
  if (dmy === 0 && mdy === 0) return iso > 0 ? "ymd" : null;
  return mdy > dmy ? "mdy" : "dmy";
}
