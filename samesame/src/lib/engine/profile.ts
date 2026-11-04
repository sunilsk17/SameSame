import {
  cellToString,
  inferDateOrder,
  keyDigits,
  keyParts,
  normalizeKey,
  normalizeText,
  parseAmount,
  parseDate,
  partCount,
  refFound,
  refTokens,
  textTokens,
  toCents,
  type RefToken,
} from "./normalize";
import { PRESETS } from "./presets";
import { ratio } from "./similarity";
import type { Cell, ColumnKind, ColumnPair, ColumnProfile, ColumnRole, PresetId, Table, TableProfile } from "./types";

const SAMPLE = 2000;

const HEADER = {
  amount: /amount|\bamt\b|total|value|paid|payment|price|\bnet\b|gross|debit|credit|\bsum\b|\bfee|balance|payout|settle|₹|\binr\b|\busd\b|\brs\b/,
  date: /date|\bdt\b|\bday\b|time|posted|created|period|\bon\b/,
  key: /\bid\b|\bno\b|number|\bnum\b|#|\bref|reference|invoice|\binv\b|order|\btxn|transaction|\butr\b|code|\bsku\b|e ?mail|phone|mobile|\broll\b|\bemp|account|\bacct\b|\bgst|\bpan\b|\bbill\b/,
  text: /name|customer|client|party|vendor|supplier|payee|payer|member|student|description|narration|remarks|particulars|details|merchant|company|attendee/,
};

/** Concepts used to line up differently named headers ("Bill No" ~ "Invoice #"). */
const CONCEPTS: [string, RegExp][] = [
  ["invoice", /invoice|\binv\b|\bbill\b/],
  ["order", /order/],
  ["ref", /\bref|reference|\butr\b|\btxn|transaction/],
  ["email", /e ?mail/],
  ["phone", /phone|mobile|contact no/],
  ["party", /name|customer|client|party|vendor|supplier|payee|payer|member|student|attendee|company|merchant/],
  ["date", /date|\bdt\b|\bday\b|posted|created|\bon\b/],
  ["amount", /amount|\bamt\b|total|value|paid|payment|price|\bnet\b|gross|\bsum\b|payout|settle/],
  ["id", /\bid\b|code|\bsku\b|\broll\b|\bemp/],
];

export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[_\-./]+/g, " ").replace(/\s+/g, " ").trim();
}

function concept(h: string): string | null {
  for (const [name, re] of CONCEPTS) if (re.test(h)) return name;
  return null;
}

function nonEmpty(table: Table, idx: number, limit = SAMPLE): Cell[] {
  const out: Cell[] = [];
  for (const row of table.rows) {
    const v = row[idx] ?? null;
    if (cellToString(v) !== "") out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

export function profileTable(table: Table): TableProfile {
  const columns: ColumnProfile[] = table.columns.map((name, index) => profileColumn(table, name, index));
  return { name: table.name, rowCount: table.rows.length, columns };
}

function profileColumn(table: Table, name: string, index: number): ColumnProfile {
  const values = nonEmpty(table, index);
  let filledCount = 0;
  for (const row of table.rows) if (cellToString(row[index] ?? null) !== "") filledCount++;
  const filled = table.rows.length ? filledCount / table.rows.length : 0;
  const strings = values.map(cellToString);
  const distinctCount = new Set(strings.map((s) => s.toLowerCase())).size;
  const distinct = values.length ? distinctCount / values.length : 0;
  const samples = strings.slice(0, 3);
  if (values.length === 0 || filled < 0.02) return { name, index, kind: "empty", filled, distinct, distinctCount, samples };

  const header = normalizeHeader(name);
  const n = values.length;
  let dateLike = 0, amountLike = 0, integers = 0, leadingZero = 0, hasLetters = 0, tokenSum = 0, digitsSum = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    const s = strings[i];
    if (v instanceof Date || (typeof v === "string" && s.length <= 32 && /\d/.test(s) && parseDate(s) !== null)) dateLike++;
    const amt = typeof v === "number" || typeof v === "string" ? parseAmount(v) : null;
    if (amt !== null) {
      amountLike++;
      if (Number.isInteger(amt)) integers++;
      if (/^0\d/.test(s)) leadingZero++;
    }
    if (/\p{L}/u.test(s)) hasLetters++;
    tokenSum += s.split(/\s+/).filter(Boolean).length;
    digitsSum += s.replace(/\D/g, "").length;
  }
  const avgTokens = tokenSum / n;
  const avgDigits = digitsSum / n;
  let kind: ColumnKind;
  if (dateLike / n >= 0.8) kind = "date";
  else if (amountLike / n >= 0.9) {
    const allInt = integers === amountLike;
    if (HEADER.key.test(header) && !HEADER.amount.test(header)) kind = "key";
    else if (allInt && leadingZero > 0) kind = "key";
    else if (allInt && distinct >= 0.98 && avgDigits >= 5 && !HEADER.amount.test(header)) kind = "key";
    else kind = "amount";
  } else if (strings.filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)).length / n >= 0.8) kind = "key";
  else if (HEADER.key.test(header) && avgTokens <= 1.3) kind = "key";
  else if (HEADER.text.test(header) && hasLetters / n >= 0.6) kind = "text";
  else if (HEADER.key.test(header)) kind = "key";
  else if (distinct >= 0.9 && avgTokens <= 1.5 && avgDigits >= 2) kind = "key";
  else if (hasLetters / n >= 0.5) kind = "text";
  else kind = "key";

  const profile: ColumnProfile = { name, index, kind, filled, distinct, distinctCount, samples };
  if (kind === "date") {
    const order = inferDateOrder(values.filter((v): v is string => typeof v === "string"));
    if (order) profile.dateOrder = order;
  }
  return profile;
}

// ------------------------------------------------------------------ pair suggestions

function headerSimilarity(x: string, y: string): number {
  const a = normalizeHeader(x), b = normalizeHeader(y);
  if (a === b) return 1;
  const base = ratio(a, b);
  const ca = concept(a), cb = concept(b);
  return Math.min(1, base * 0.6 + (ca && ca === cb ? 0.5 : 0));
}

function overlap<T>(xs: Set<T>, ys: Set<T>): number {
  if (xs.size === 0 || ys.size === 0) return 0;
  const [small, big] = xs.size <= ys.size ? [xs, ys] : [ys, xs];
  let hit = 0;
  for (const v of small) if (big.has(v)) hit++;
  return hit / small.size;
}

function columnValues(t: Table, idx: number): Cell[] {
  const out: Cell[] = [];
  for (const row of t.rows) {
    const v = row[idx] ?? null;
    if (cellToString(v) !== "") out.push(v);
  }
  return out;
}

/**
 * Share of one side's sampled values that appear anywhere in the other side, taking the
 * better direction. Comparing a sample against the full column avoids missing overlap when
 * files are in different orders.
 */
function crossOverlap<T>(va: T[], vb: T[]): number {
  if (!va.length || !vb.length) return 0;
  const fullA = new Set(va), fullB = new Set(vb);
  const sampleA = [...new Set(va.slice(0, SAMPLE))];
  const sampleB = [...new Set(vb.slice(0, SAMPLE))];
  let hitA = 0, hitB = 0;
  for (const v of sampleA) if (fullB.has(v)) hitA++;
  for (const v of sampleB) if (fullA.has(v)) hitB++;
  return Math.max(hitA / sampleA.length, hitB / sampleB.length);
}

function valueOverlap(a: Table, ia: number, b: Table, ib: number, role: ColumnRole): number {
  const va = columnValues(a, ia), vb = columnValues(b, ib);
  switch (role) {
    case "key": {
      const exact = crossOverlap(va.map(normalizeKey), vb.map(normalizeKey));
      const digits = crossOverlap(
        va.map(keyDigits).filter((d) => d.length >= 3),
        vb.map(keyDigits).filter((d) => d.length >= 3),
      );
      return Math.max(exact, digits * 0.9);
    }
    case "text": {
      const exact = crossOverlap(va.map(normalizeText), vb.map(normalizeText));
      const tok = crossOverlap(
        va.slice(0, 20000).flatMap((v) => textTokens(normalizeText(v))),
        vb.slice(0, 20000).flatMap((v) => textTokens(normalizeText(v))),
      );
      return Math.max(exact, tok * 0.8);
    }
    case "amount": {
      const cents = (vs: Cell[]) =>
        vs.map(parseAmount).filter((x): x is number => x !== null).map((x) => Math.abs(toCents(x)));
      return Math.max(0.25, crossOverlap(cents(va), cents(vb)));
    }
    case "date": {
      const da = va.slice(0, 20000).map((v) => parseDate(v)).filter((x): x is number => x !== null);
      const db = vb.slice(0, 20000).map((v) => parseDate(v)).filter((x): x is number => x !== null);
      if (!da.length || !db.length) return 0;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const d of da) { if (d < a0) a0 = d; if (d > a1) a1 = d; }
      for (const d of db) { if (d < b0) b0 = d; if (d > b1) b1 = d; }
      const inter = Math.min(a1, b1) - Math.max(a0, b0);
      if (inter < 0) return inter > -60 ? 0.5 : 0;
      return Math.max(0.5, Math.min(1, (inter + 1) / (Math.min(a1 - a0, b1 - b0) + 1)));
    }
    default:
      return 0;
  }
}

/**
 * Share of one table's plain IDs (with digits) that appear inside the other table's free text,
 * e.g. invoice numbers quoted in bank narrations. 0 when the text column is not free text.
 */
export function refOverlap(keyTable: Table, ki: number, textTable: Table, ti: number): number {
  const byDigits = new Map<string, RefToken[]>();
  let textRows = 0, longRows = 0;
  for (const row of textTable.rows) {
    const v = row[ti] ?? null;
    if (cellToString(v) === "") continue;
    if (++textRows > 20000) break;
    if (partCount(v) < 3) continue;
    longRows++;
    for (const t of refTokens(v)) {
      const list = byDigits.get(t.digits);
      if (list) {
        if (list.length < 50) list.push(t);
      } else byDigits.set(t.digits, [t]);
    }
  }
  if (textRows === 0 || longRows / Math.min(textRows, 20000) < 0.5) return 0;
  let sampled = 0, found = 0;
  for (const row of keyTable.rows) {
    const v = row[ki] ?? null;
    if (partCount(v) === 0 || partCount(v) > 2) continue;
    const p = keyParts(v);
    if (!p.digits || p.email) continue;
    if (++sampled > SAMPLE) break;
    if (refFound(p, byDigits.get(p.digits) ?? [])) found++;
  }
  return sampled ? found / Math.min(sampled, SAMPLE) : 0;
}

const ROLE_ORDER: ColumnRole[] = ["key", "amount", "date", "text", "compare"];

/**
 * Propose column pairs for a preset from header names and the values themselves.
 * The user can always edit the result.
 */
export function suggestPairs(a: Table, pa: TableProfile, b: Table, pb: TableProfile, presetId: PresetId): ColumnPair[] {
  const preset = PRESETS[presetId];
  const withDefaults = (pair: ColumnPair): ColumnPair => {
    const role = pair.role;
    const out: ColumnPair = { ...pair };
    const tol = preset.tolerance[role];
    if (tol) out.tolerance = { ...tol };
    if (preset.required[role]) out.required = true;
    if (preset.bonusOnly[role]) out.bonusOnly = true;
    if (role === "amount" && preset.matchSign) out.matchSign = true;
    if (role === "date") {
      const oa = pa.columns.find((c) => c.name === pair.a)?.dateOrder;
      const ob = pb.columns.find((c) => c.name === pair.b)?.dateOrder;
      out.dateOrder = oa && ob && oa === ob ? oa : oa ?? ob ?? "auto";
    }
    return out;
  };

  if (presetId === "versions") return suggestVersionPairs(a, pa, b, pb).map(withDefaults);

  /** textSide: for an ID found inside the other file's free text, which side holds the text. */
  interface Cand { pair: ColumnPair; score: number; textSide?: "a" | "b" }
  const cands: Cand[] = [];
  for (const ca of pa.columns) {
    if (ca.kind === "empty") continue;
    for (const cb of pb.columns) {
      if (cb.kind === "empty" || cb.kind !== ca.kind) continue;
      const role = ca.kind as Exclude<ColumnRole, "compare">;
      if (preset.limits[role] === 0) continue;
      const h = headerSimilarity(ca.name, cb.name);
      const o = valueOverlap(a, ca.index, b, cb.index, role);
      // Low-cardinality columns (status, department) cannot identify a row.
      const categorical = (c: ColumnProfile) => (c.distinctCount <= 12 && c.distinct < 0.5) || c.distinct < 0.02;
      if ((role === "key" || role === "text") && (categorical(ca) || categorical(cb))) continue;
      if (role === "key" && o < 0.05 && h < 0.95) continue;
      if (role === "text" && o < 0.05 && h < 0.5) continue;
      let score = role === "date" ? 0.5 * h + 0.5 * o : 0.4 * h + 0.6 * o;
      if (role === "amount") {
        // A net amount derived from Debit/Credit columns covers both directions: right for a bank
        // reconciliation, while matching invoices wants the one-directional column (Deposit).
        const derived = (a.derived?.includes(ca.name) ? 1 : 0) + (b.derived?.includes(cb.name) ? 1 : 0);
        score += preset.preferNetAmount ? 0.4 * derived : -0.15 * derived;
      }
      if (score < 0.25) continue;
      cands.push({ pair: { a: ca.name, b: cb.name, role }, score });
    }
  }
  // IDs from one file quoted inside the other file's free text (invoice numbers in bank narrations).
  if (preset.limits.key > 0) {
    for (const ca of pa.columns) {
      for (const cb of pb.columns) {
        let o = 0, textSide: "a" | "b";
        if (ca.kind === "key" && cb.kind === "text") {
          o = refOverlap(a, ca.index, b, cb.index);
          textSide = "b";
        } else if (ca.kind === "text" && cb.kind === "key") {
          o = refOverlap(b, cb.index, a, ca.index);
          textSide = "a";
        } else continue;
        if (o >= 0.15) cands.push({ pair: { a: ca.name, b: cb.name, role: "key" }, score: 0.1 + 0.6 * o, textSide });
      }
    }
  }
  cands.sort((x, y) => y.score - x.score || x.pair.a.localeCompare(y.pair.a) || x.pair.b.localeCompare(y.pair.b));
  // Column → the role it is used for. A free-text column can hold both the party name (text pair)
  // and quoted references (a key pair "found in" it), so those two may share a column.
  const usedA = new Map<string, ColumnRole>(), usedB = new Map<string, ColumnRole>();
  const refText = new Set<string>();
  const refPairs = new Set<ColumnPair>();
  const counts: Record<string, number> = {};
  const chosen: ColumnPair[] = [];
  for (const c of cands) {
    const role = c.pair.role as Exclude<ColumnRole, "compare">;
    if ((counts[role] ?? 0) >= preset.limits[role]) continue;
    if (c.textSide) {
      const [keyUsed, keyCol, textUsed, textCol] =
        c.textSide === "b" ? [usedA, c.pair.a, usedB, c.pair.b] : [usedB, c.pair.b, usedA, c.pair.a];
      if (keyUsed.has(keyCol) || refText.has(c.textSide + ":" + textCol)) continue;
      if (textUsed.has(textCol) && textUsed.get(textCol) !== "text") continue;
      keyUsed.set(keyCol, "key");
      refText.add(c.textSide + ":" + textCol);
      refPairs.add(c.pair);
    } else {
      const sharedA = role === "text" && refText.has("a:" + c.pair.a);
      const sharedB = role === "text" && refText.has("b:" + c.pair.b);
      if ((usedA.has(c.pair.a) && !sharedA) || (usedB.has(c.pair.b) && !sharedB)) continue;
      if (!usedA.has(c.pair.a)) usedA.set(c.pair.a, role);
      if (!usedB.has(c.pair.b)) usedB.set(c.pair.b, role);
    }
    counts[role] = (counts[role] ?? 0) + 1;
    chosen.push(c.pair);
  }
  // Lists of people: fall back to a text pair on name-like keys if nothing else was found.
  if (presetId === "names" && !chosen.some((p) => p.role === "text")) {
    const ta = pa.columns.find((c) => c.kind === "text" && !usedA.has(c.name));
    const tb = pb.columns.find((c) => c.kind === "text" && !usedB.has(c.name));
    if (ta && tb) chosen.push({ a: ta.name, b: tb.name, role: "text" });
  }
  chosen.sort((x, y) => ROLE_ORDER.indexOf(x.role) - ROLE_ORDER.indexOf(y.role));
  // An ID found in free text only ever counts as evidence for a match, never against it.
  return chosen.map((p) => (refPairs.has(p) ? { ...withDefaults(p), bonusOnly: true } : withDefaults(p)));
}

function suggestVersionPairs(a: Table, pa: TableProfile, b: Table, pb: TableProfile): ColumnPair[] {
  const byHeader = new Map(pb.columns.map((c) => [normalizeHeader(c.name), c]));
  const common: [ColumnProfile, ColumnProfile][] = [];
  for (const ca of pa.columns) {
    const cb = byHeader.get(normalizeHeader(ca.name));
    if (cb) common.push([ca, cb]);
  }
  // Key: the most unique column present in both, preferring ID-like ones.
  const keyCand = common
    .filter(([ca, cb]) => ca.kind !== "empty" && ca.distinct >= 0.95 && cb.distinct >= 0.95)
    .sort(
      ([x1], [y1]) =>
        (y1.kind === "key" ? 1 : 0) - (x1.kind === "key" ? 1 : 0) || y1.distinct - x1.distinct || x1.index - y1.index,
    )[0];
  const pairs: ColumnPair[] = [];
  if (keyCand) pairs.push({ a: keyCand[0].name, b: keyCand[1].name, role: "key" });
  for (const [ca, cb] of common) {
    if (keyCand && ca.name === keyCand[0].name) continue;
    pairs.push({ a: ca.name, b: cb.name, role: "compare" });
  }
  return pairs;
}
