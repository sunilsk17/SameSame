import { assignOneToOne, type Edge } from "./assign";
import {
  cellToString,
  formatAmount,
  keyParts,
  keyRelation,
  normalizeText,
  isFreeText,
  refFound,
  refTokens,
  parseAmount,
  parseDate,
  inferDateOrder,
  textTokens,
  toCents,
  type KeyParts,
  type RefToken,
} from "./normalize";
import { bigrams, dice, textSimilarity, type PreparedText } from "./similarity";
import { findSmallSubsetInLargePool, findSubset, MAX_POOL, type SubsetCandidate } from "./subsetSum";
import type {
  Bucket,
  Cell,
  CellDiff,
  ColumnPair,
  ColumnRole,
  MatchConfig,
  MatchResult,
  MatchRow,
  MatchSummary,
  DateOrder,
  ProgressFn,
  Side,
  Table,
} from "./types";

export const ENGINE_VERSION = "0.1.0";

export const DEFAULT_MATCH_THRESHOLD = 0.82;
export const DEFAULT_REVIEW_THRESHOLD = 0.6;

const DEFAULT_WEIGHTS: Record<ColumnRole, number> = { key: 4, amount: 3, date: 1.5, text: 2.5, compare: 0 };
/** Key component scores: the same number written differently, and the same number under another prefix. */
const KEY_CLOSE = 0.92;
const KEY_WEAK = 0.6;
/** Digit postings longer than this are too common to be evidence (e.g. a column of small numbers). */
const DIGIT_POSTING_LIMIT = 200;
/** Rows with a similar name considered for each group target (a customer's open invoices). */
const GROUP_NAME_HITS = 60;
const AMOUNT_CANDIDATES = 40;
const AMOUNT_SCAN_LIMIT = 5000;
const TEXT_CANDIDATES = 30;
const TEXT_SHORTLIST = 300;
const TEXT_POSTING_LIMIT = 1000;
const BRUTE_FORCE_LIMIT = 4_000_000;

// ------------------------------------------------------------------ preparation

interface KeyCol {
  role: "key";
  keys: string[];
  digits: string[];
  parts: KeyParts[];
  /** Reference tokens for free-text values (e.g. a bank narration); null for plain IDs. */
  tokens: (RefToken[] | null)[];
  /** 1 when the value is a plain ID ("INV 1023", "407-3608243-6410245"), usable as a needle in text. */
  simple: Uint8Array;
}
interface AmountCol { role: "amount"; cents: Float64Array }
interface DateCol { role: "date"; days: Float64Array }
interface TextCol { role: "text"; texts: PreparedText[] }
interface CompareCol { role: "compare"; values: string[] }
type PreparedCol = KeyCol | AmountCol | DateCol | TextCol | CompareCol;

interface PreparedPair {
  pair: ColumnPair;
  label: string;
  diffLabel: string;
  ia: number;
  ib: number;
  weight: number;
  required: boolean;
  a: PreparedCol;
  b: PreparedCol;
  absCents: number;
  pct: number;
  /** Learned B/A amount ratio (e.g. 0.9764 when payouts are net of a 2.36% fee). 1 = none. */
  ratio: number;
  /** Learned sign relation between A and B amounts: 1 same, -1 opposite (books vs bank), 0 unknown. */
  signRelation: number;
  days: number;
  similarity: number;
}

function applyStrip(raw: string, prefixes: string[]): string {
  for (const p of prefixes) {
    if (p && raw.toLowerCase().startsWith(p.toLowerCase())) return raw.slice(p.length).trim();
  }
  return raw;
}

/** Day/month order of a date column, inferred from up to 2,000 text values. */
function inferColumnOrder(table: Table, idx: number): DateOrder {
  const sample: string[] = [];
  for (let r = 0; r < table.rows.length && sample.length < 2000; r++) {
    const v = table.rows[r][idx];
    if (typeof v === "string" && v.trim()) sample.push(v);
  }
  return inferDateOrder(sample) ?? "auto";
}

function prepareColumn(table: Table, idx: number, role: ColumnRole, pair: ColumnPair, prefixes: string[], order?: DateOrder): PreparedCol {
  const n = table.rows.length;
  const raw = (r: number) => {
    const v = table.rows[r][idx] ?? null;
    if (prefixes.length && typeof v === "string") return applyStrip(v, prefixes);
    return v;
  };
  switch (role) {
    case "key": {
      const keys = new Array<string>(n), digits = new Array<string>(n), parts = new Array<KeyParts>(n);
      const tokens = new Array<RefToken[] | null>(n), simple = new Uint8Array(n);
      for (let r = 0; r < n; r++) {
        const v = raw(r);
        const p = keyParts(v);
        parts[r] = p;
        keys[r] = p.key;
        digits[r] = p.email ? "" : p.digits;
        const free = isFreeText(v);
        simple[r] = free ? 0 : 1;
        tokens[r] = free ? refTokens(v) : null;
      }
      return { role, keys, digits, parts, tokens, simple };
    }
    case "amount": {
      const cents = new Float64Array(n);
      for (let r = 0; r < n; r++) {
        const p = parseAmount(raw(r));
        cents[r] = p === null ? NaN : toCents(p);
      }
      return { role, cents };
    }
    case "date": {
      let dateOrder = order ?? pair.dateOrder ?? "auto";
      if (dateOrder === "auto") dateOrder = inferColumnOrder(table, idx);
      const days = new Float64Array(n);
      for (let r = 0; r < n; r++) {
        const d = parseDate(raw(r), dateOrder);
        days[r] = d === null ? NaN : d;
      }
      return { role, days };
    }
    case "text": {
      const texts = new Array<PreparedText>(n);
      for (let r = 0; r < n; r++) {
        const norm = normalizeText(raw(r));
        const tokens = textTokens(norm);
        const sorted = tokens.slice().sort().join(" ");
        texts[r] = { norm, tokens, sorted, grams: bigrams(sorted) };
      }
      return { role, texts };
    }
    case "compare": {
      const values = new Array<string>(n);
      for (let r = 0; r < n; r++) values[r] = cellToString(raw(r));
      return { role, values };
    }
  }
}

function activeRows(table: Table, side: Side, config: MatchConfig): { rows: number[]; ignored: number } {
  const ruleCols: { idx: number; value: string | null }[] = [];
  for (const r of config.rules) {
    if (r.side !== side) continue;
    if (r.kind === "ignoreIfContains" && r.value) ruleCols.push({ idx: table.columns.indexOf(r.column), value: r.value.toLowerCase() });
    else if (r.kind === "ignoreIfEmpty") ruleCols.push({ idx: table.columns.indexOf(r.column), value: null });
  }
  const rows: number[] = [];
  let ignored = 0;
  for (let r = 0; r < table.rows.length; r++) {
    const row = table.rows[r];
    if (!row || row.every((c) => cellToString(c) === "")) {
      ignored++;
      continue;
    }
    let skip = false;
    for (const rc of ruleCols) {
      if (rc.idx < 0) continue;
      const text = cellToString(row[rc.idx] ?? null);
      if (rc.value === null ? text === "" : text.toLowerCase().includes(rc.value)) {
        skip = true;
        break;
      }
    }
    if (skip) ignored++;
    else rows.push(r);
  }
  return { rows, ignored };
}

/** Per-pair date orders to use instead of inferring them (explaining rows taken from a larger file). */
type OrderOverride = Map<ColumnPair, { a: DateOrder; b: DateOrder }>;

function preparePairs(a: Table, b: Table, config: MatchConfig, warnings: string[], orders?: OrderOverride): PreparedPair[] {
  const out: PreparedPair[] = [];
  for (const pair of config.pairs) {
    const ia = a.columns.indexOf(pair.a);
    const ib = b.columns.indexOf(pair.b);
    if (ia < 0 || ib < 0) {
      warnings.push(`Column pair "${pair.a}" ↔ "${pair.b}" skipped: column not found.`);
      continue;
    }
    const prefixesA = config.rules
      .filter((r) => r.kind === "stripPrefix" && r.side === "a" && r.column === pair.a)
      .map((r) => (r as { prefix: string }).prefix);
    const prefixesB = config.rules
      .filter((r) => r.kind === "stripPrefix" && r.side === "b" && r.column === pair.b)
      .map((r) => (r as { prefix: string }).prefix);
    const t = pair.tolerance ?? {};
    out.push({
      pair,
      label: pair.a,
      diffLabel: pair.a === pair.b ? pair.a : `${pair.a} ↔ ${pair.b}`,
      ia,
      ib,
      weight: pair.weight ?? DEFAULT_WEIGHTS[pair.role],
      required: pair.required ?? false,
      a: prepareColumn(a, ia, pair.role, pair, prefixesA, orders?.get(pair)?.a),
      b: prepareColumn(b, ib, pair.role, pair, prefixesB, orders?.get(pair)?.b),
      absCents: Math.round((t.abs ?? 0) * 100),
      ratio: 1,
      signRelation: 0,
      pct: Math.max(0, t.pct ?? 0),
      days: Math.max(0, Math.round(t.days ?? 0)),
      similarity: Math.min(1, Math.max(0.5, t.similarity ?? 0.85)),
    });
  }
  return out;
}

// ------------------------------------------------------------------ scoring

interface Component {
  pp: PreparedPair;
  /** null = no evidence (a value missing on one side). */
  score: number | null;
  /** Raw measure for explanations: amount diff (cents), date diff (days), similarity. */
  detail: number;
  kind: "equal" | "close" | "different" | "missing";
  /** Key found inside the other side's text: "a" = A's ID in B's text, "b" = B's ID in A's text. */
  foundIn?: "a" | "b";
  /** Amounts in opposite directions (money in vs money out) when the pair must agree on direction. */
  wrongWay?: boolean;
}

/** Whether one side's plain ID appears in the other side's free text (a narration). */
function refBetween(A: KeyCol, ra: number, B: KeyCol, rb: number): "a" | "b" | null {
  const tb = B.tokens[rb];
  if (tb && A.simple[ra] && refFound(A.parts[ra], tb)) return "a";
  const ta = A.tokens[ra];
  if (ta && B.simple[rb] && refFound(B.parts[rb], ta)) return "b";
  return null;
}

function allowedCents(pp: PreparedPair, x: number, y: number): number {
  return Math.max(pp.absCents, Math.round((pp.pct / 100) * Math.max(Math.abs(x), Math.abs(y))));
}

function compareComponent(pp: PreparedPair, ra: number, rb: number): Component {
  const A = pp.a, B = pp.b;
  if (A.role === "key" && B.role === "key") {
    const rel = keyRelation(A.parts[ra], B.parts[rb]);
    if (rel === "different" || rel === "weak") {
      const found = refBetween(A, ra, B, rb);
      if (found) return { pp, score: KEY_CLOSE, detail: KEY_CLOSE, kind: "close", foundIn: found };
    }
    switch (rel) {
      case "missing":
        return { pp, score: null, detail: 0, kind: "missing" };
      case "equal":
        return { pp, score: 1, detail: 1, kind: "equal" };
      case "close":
        return { pp, score: KEY_CLOSE, detail: KEY_CLOSE, kind: "close" };
      case "weak":
        if (pp.pair.bonusOnly) return { pp, score: null, detail: 0, kind: "missing" };
        return { pp, score: KEY_WEAK, detail: KEY_WEAK, kind: "close" };
      default:
        if (pp.pair.bonusOnly) return { pp, score: null, detail: 0, kind: "missing" };
        return { pp, score: 0, detail: 0, kind: "different" };
    }
  }
  if (A.role === "amount" && B.role === "amount") {
    const x0 = A.cents[ra], y = B.cents[rb];
    if (Number.isNaN(x0) || Number.isNaN(y)) return { pp, score: null, detail: 0, kind: "missing" };
    const x = pp.ratio === 1 ? x0 : Math.round(x0 * pp.ratio);
    const diff = Math.abs(Math.abs(x) - Math.abs(y));
    if (pp.pair.matchSign && pp.signRelation !== 0 && x0 !== 0 && y !== 0 && Math.sign(x0) * pp.signRelation !== Math.sign(y)) {
      return { pp, score: 0, detail: diff, kind: "different", wrongWay: true };
    }
    if (diff === 0) return { pp, score: 1, detail: 0, kind: "equal" };
    const allowed = allowedCents(pp, x, y);
    if (diff <= allowed) return { pp, score: 0.95 - 0.25 * (diff / allowed), detail: diff, kind: "close" };
    return { pp, score: 0, detail: diff, kind: "different" };
  }
  if (A.role === "date" && B.role === "date") {
    const x = A.days[ra], y = B.days[rb];
    if (Number.isNaN(x) || Number.isNaN(y)) return { pp, score: null, detail: 0, kind: "missing" };
    const d = y - x;
    if (d === 0) return { pp, score: 1, detail: 0, kind: "equal" };
    if (Math.abs(d) <= pp.days) return { pp, score: 0.95 - 0.35 * (Math.abs(d) / pp.days), detail: d, kind: "close" };
    return { pp, score: 0, detail: d, kind: "different" };
  }
  if (A.role === "text" && B.role === "text") {
    const ta = A.texts[ra], tb = B.texts[rb];
    if (!ta.norm || !tb.norm) return { pp, score: null, detail: 0, kind: "missing" };
    const sim = textSimilarity(ta, tb);
    if (sim >= 0.999) return { pp, score: 1, detail: 1, kind: "equal" };
    const thr = pp.similarity;
    if (sim >= thr) {
      const s = thr >= 1 ? 1 : 0.75 + 0.25 * ((sim - thr) / (1 - thr));
      return { pp, score: s, detail: sim, kind: "close" };
    }
    return { pp, score: sim * 0.6, detail: sim, kind: "different" };
  }
  return { pp, score: null, detail: 0, kind: "missing" };
}

interface Scored {
  score: number;
  tie: number;
  comps: Component[];
}

function scorePair(pairs: PreparedPair[], ra: number, rb: number): Scored | null {
  let wsum = 0, ssum = 0, tie = 0, keyEqual = false, keyClose = false;
  const presentRoles: ColumnRole[] = [];
  const comps: Component[] = [];
  for (const pp of pairs) {
    if (pp.pair.role === "compare") continue;
    const c = compareComponent(pp, ra, rb);
    comps.push(c);
    // "Must agree": a value that differs, or is missing on either side, rules the pair out.
    if (pp.required && (c.score === 0 || c.score === null)) return null;
    if (c.score === null) continue;
    wsum += pp.weight;
    ssum += pp.weight * c.score;
    presentRoles.push(pp.pair.role);
    if (c.kind === "equal" && pp.pair.role === "key") keyEqual = true;
    if (c.kind === "close" && pp.pair.role === "key" && c.score >= KEY_CLOSE) keyClose = true;
    if (pp.pair.role === "amount") tie += c.detail / 100;
    if (pp.pair.role === "date") tie += Math.abs(c.detail);
    if (pp.pair.role === "text") tie += 1 - (c.score ?? 0);
  }
  if (wsum === 0) return null;
  let score = ssum / wsum;
  // An amount or a date on its own is weak evidence: many rows share them.
  if (presentRoles.length === 1 && (presentRoles[0] === "amount" || presentRoles[0] === "date") &&
      pairs.filter((p) => p.pair.role !== "compare").length > 1) score *= 0.85;
  // An equal identifier (invoice no., order id, email) is decisive unless a required field
  // disagreed (handled above); differing fields still show up as differences.
  if (keyEqual) score = Math.max(score, 0.9);
  else if (keyClose) score = Math.max(score, 0.84);
  return { score, tie, comps };
}

// ------------------------------------------------------------------ blocking

function buildKeyIndex(pp: PreparedPair, rowsB: number[]) {
  const B = pp.b as KeyCol;
  const byKey = new Map<string, number[]>();
  const byDigits = new Map<string, number[]>();
  const byPhone = new Map<string, number[]>();
  const byToken = new Map<string, number[]>();
  for (const r of rowsB) {
    const k = B.keys[r];
    if (k) push(byKey, k, r);
    const d = B.digits[r];
    if (d && B.simple[r]) push(byDigits, d, r);
    if (d.length >= 10 && !B.parts[r].letters) push(byPhone, d.slice(-10), r);
    const toks = B.tokens[r];
    if (toks) for (const t of new Set(toks.map((x) => x.digits))) push(byToken, t, r);
  }
  return { byKey, byDigits, byPhone, byToken };
}

function push<K>(map: Map<K, number[]>, k: K, v: number) {
  const l = map.get(k);
  if (l) l.push(v);
  else map.set(k, [v]);
}

interface AmountIndex { order: number[]; values: number[] }

function buildAmountIndex(pp: PreparedPair, rowsB: number[]): AmountIndex {
  const B = pp.b as AmountCol;
  const order = rowsB.filter((r) => !Number.isNaN(B.cents[r]));
  order.sort((x, y) => Math.abs(B.cents[x]) - Math.abs(B.cents[y]) || x - y);
  return { order, values: order.map((r) => Math.abs(B.cents[r])) };
}

function lowerBound(arr: number[], x: number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function amountCandidates(
  pp: PreparedPair,
  idx: AmountIndex,
  ra: number,
  datePair: PreparedPair | undefined,
  out: Set<number>,
) {
  const x = (pp.a as AmountCol).cents[ra];
  if (Number.isNaN(x)) return;
  const ax = Math.round(Math.abs(x) * pp.ratio);
  const p = Math.min(pp.pct / 100, 0.9);
  const lo = ax - Math.max(pp.absCents, Math.ceil(p * ax)) - 1;
  const hi = ax + Math.max(pp.absCents, Math.ceil((p * ax) / (1 - p))) + 1;
  const start = lowerBound(idx.values, ax);
  let left = start - 1, right = start, taken = 0, scanned = 0;
  const dA = datePair ? (datePair.a as DateCol).days[ra] : NaN;
  const dB = datePair ? (datePair.b as DateCol).days : null;
  const window = datePair ? Math.max(datePair.days, 0) : 0;
  while (taken < AMOUNT_CANDIDATES && scanned < AMOUNT_SCAN_LIMIT) {
    const canLeft = left >= 0 && idx.values[left] >= lo;
    const canRight = right < idx.values.length && idx.values[right] <= hi;
    if (!canLeft && !canRight) break;
    let pick: number;
    if (canLeft && (!canRight || ax - idx.values[left] <= idx.values[right] - ax)) pick = left--;
    else pick = right++;
    scanned++;
    const rb = idx.order[pick];
    if (dB && !Number.isNaN(dA) && !Number.isNaN(dB[rb]) && Math.abs(dB[rb] - dA) > window) continue;
    out.add(rb);
    taken++;
  }
}

function textKeys(t: PreparedText): string[] {
  const keys: string[] = [];
  const toks = t.tokens;
  // Words with digits (UTRs, IFSC codes, account numbers) are matched whole, never by prefix:
  // their prefixes are not names and would pull in thousands of unrelated rows.
  const words = toks.filter((t) => !/\d/.test(t));
  for (const tok of toks) keys.push("t:" + tok);
  for (const tok of words) {
    if (tok.length >= 4) keys.push("p:" + tok.slice(0, 3));
    if (tok.length >= 3) keys.push("s:" + tok.slice(0, 2));
  }
  const sorted = words.slice().sort();
  for (let i = 0; i + 1 < sorted.length; i++) keys.push("q:" + sorted[i] + "|" + sorted[i + 1]);
  if (toks.length === 0 && t.norm) keys.push("n:" + t.norm);
  return keys;
}

const keyWeight = (k: string) => (k.startsWith("q:") ? 3 : k.startsWith("t:") ? 2 : 1);

/**
 * Blocking index over one side's text column. `query` returns likely partners for a
 * string: identical names first (cheap), otherwise rows sharing rare words, word pairs or
 * word prefixes, shortlisted by shared-key weight and re-ranked by bigram overlap.
 */
class TextIndex {
  private postings = new Map<string, number[]>();
  private exact = new Map<string, number[]>();
  private counts: Float32Array;
  private touched: number[] = [];
  private hist = new Uint32Array(256);

  constructor(private col: TextCol, rows: number[], size: number) {
    this.counts = new Float32Array(size);
    for (const r of rows) {
      const t = col.texts[r];
      if (!t.norm) continue;
      push(this.exact, t.sorted, r);
      for (const k of new Set(textKeys(t))) push(this.postings, k, r);
    }
  }

  query(t: PreparedText, limit: number, out: Set<number> | number[], useExact = true): void {
    if (!t.norm) return;
    const add = (r: number) => (Array.isArray(out) ? out.push(r) : out.add(r));
    if (useExact) {
      const same = this.exact.get(t.sorted);
      if (same && same.length <= limit) {
        for (const r of same) add(r);
        return;
      }
    }
    const counts = this.counts, touched = this.touched;
    for (const k of new Set(textKeys(t))) {
      const list = this.postings.get(k);
      if (!list || list.length > TEXT_POSTING_LIMIT) continue;
      if (k.startsWith("s:") && list.length > TEXT_POSTING_LIMIT / 4) continue;
      const w = keyWeight(k);
      for (const r of list) {
        if (counts[r] === 0) touched.push(r);
        counts[r] += w;
      }
    }
    if (touched.length === 0) return;
    // Re-rank by bigram overlap only the rows sharing the most keys: three times the number
    // asked for is plenty, and bigram overlap with long texts (narrations) is costly.
    const keep = Math.min(TEXT_SHORTLIST, Math.max(limit * 3, 60));
    let shortlist = touched;
    if (touched.length > keep) {
      // Shared-key weights are small integers, so a histogram finds the cut-off without sorting.
      const hist = this.hist.fill(0);
      for (const r of touched) hist[Math.min(255, counts[r])]++;
      let cut = 255;
      for (let acc = 0; cut > 0; cut--) {
        acc += hist[cut];
        if (acc >= keep) break;
      }
      shortlist = touched.filter((r) => counts[r] > cut);
      for (const r of touched) {
        if (shortlist.length >= keep) break;
        if (counts[r] === cut) shortlist.push(r);
      }
    }
    const g = t.grams ?? bigrams(t.sorted);
    const ranked = shortlist
      .map((r) => [r, dice(g, this.col.texts[r].grams ?? bigrams(this.col.texts[r].sorted)) + counts[r] * 0.01] as const)
      .sort((x, y) => y[1] - x[1] || x[0] - y[0]);
    for (const r of touched) counts[r] = 0;
    touched.length = 0;
    for (let i = 0; i < ranked.length && i < limit; i++) add(ranked[i][0]);
  }
}

// ------------------------------------------------------------------ explanations

function describe(comps: Component[]): string {
  const parts: string[] = [];
  for (const c of comps) {
    const name = c.pp.label;
    switch (c.pp.pair.role) {
      case "key":
        if (c.kind === "equal") parts.push(`${name} equal`);
        else if (c.foundIn === "a") parts.push(`${c.pp.pair.a} found in ${c.pp.pair.b}`);
        else if (c.foundIn === "b") parts.push(`${c.pp.pair.b} found in ${c.pp.pair.a}`);
        else if (c.kind === "close") parts.push(c.detail >= KEY_CLOSE ? `${name} same number` : `${name} same number, different prefix`);
        else if (c.kind === "different") parts.push(`${name} differs`);
        break;
      case "amount": {
        const fee = c.pp.ratio !== 1 ? ` after the usual ${feeText(c.pp.ratio)}` : "";
        if (c.wrongWay) parts.push("amount in the opposite direction");
        else if (c.kind === "equal") parts.push(`amount equal${fee}`);
        else if (c.kind !== "missing") parts.push(`amount differs by ${formatAmount(c.detail)}${fee}`);
        break;
      }
      case "date":
        if (c.kind === "equal") parts.push("same date");
        else if (c.kind !== "missing") parts.push(`date ${c.detail > 0 ? "+" : ""}${c.detail} day${Math.abs(c.detail) === 1 ? "" : "s"}`);
        break;
      case "text":
        if (c.kind === "equal") parts.push(`${name} equal`);
        else if (c.kind !== "missing") parts.push(`${name} ${Math.round(c.detail * 100)}% similar`);
        break;
    }
  }
  return parts.join(" · ");
}

function feeText(ratio: number): string {
  const pct = Math.abs(1 - ratio) * 100;
  return `${pct.toFixed(2)}% ${ratio < 1 ? "deduction" : "uplift"}`;
}

/**
 * Learn whether the two files record a direction with the same sign or opposite signs, from
 * strong candidate pairs whose amounts agree. A cash book records money into the bank as a
 * debit, the bank statement as a credit, so their net amounts have opposite signs.
 * Needs at least 5 such pairs, 80% of them agreeing; otherwise 0 (unknown).
 */
function learnSignRelation(pp: PreparedPair, edges: Edge[], matchT: number): number {
  const A = pp.a as AmountCol, B = pp.b as AmountCol;
  let same = 0, opposite = 0;
  for (const e of edges) {
    if (e.score < matchT) continue;
    const x = A.cents[e.a], y = B.cents[e.b];
    if (!x || !y || Number.isNaN(x) || Number.isNaN(y)) continue;
    if (Math.abs(Math.abs(x) - Math.abs(y)) > allowedCents(pp, x, y)) continue;
    if (Math.sign(x) === Math.sign(y)) same++;
    else opposite++;
  }
  const total = same + opposite;
  if (total < 5) return 0;
  if (opposite >= 0.8 * total) return -1;
  if (same >= 0.8 * total) return 1;
  return 0;
}

/**
 * Learn a consistent B/A amount ratio (fees, tax) from pairs already anchored by a key.
 * Only accepted when at least 8 anchored pairs agree within 1% of each other.
 */
function learnRatio(pp: PreparedPair, anchored: Edge[]): { ratio: number; spreadPct: number } | null {
  if (pp.pct <= 0) return null;
  const A = pp.a as AmountCol, B = pp.b as AmountCol;
  const ratios: number[] = [];
  for (const e of anchored) {
    const x = Math.abs(A.cents[e.a]), y = Math.abs(B.cents[e.b]);
    if (x > 0 && y > 0 && !Number.isNaN(x) && !Number.isNaN(y)) ratios.push(y / x);
  }
  if (ratios.length < 8) return null;
  ratios.sort((p, q) => p - q);
  const median = ratios[Math.floor(ratios.length / 2)];
  const p10 = ratios[Math.floor(ratios.length * 0.1)];
  const p90 = ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * 0.9))];
  if (p90 - p10 > 0.01 * median) return null;
  if (Math.abs(median - 1) < 0.002) return null;
  return { ratio: median, spreadPct: ((p90 - p10) / median) * 100 };
}

/**
 * Differences worth showing a person. Expected variation is not a difference: a payment
 * dated after its invoice (inside the date window), "Pvt Ltd" vs "Private Limited",
 * "INV-1057" vs "1057", or a fee already explained by a learned ratio.
 */
function diffsFor(pairs: PreparedPair[], a: Table, b: Table, ra: number, rb: number): CellDiff[] {
  const out: CellDiff[] = [];
  for (const pp of pairs) {
    const A = pp.a, B = pp.b;
    let differs = false;
    if (A.role === "key" && B.role === "key") {
      // A value missing on one side is missing information, not a conflict; the same number
      // written differently ("INV-0012" vs "12") is expected variation.
      const rel = keyRelation(A.parts[ra], B.parts[rb]);
      if (rel === "different" || rel === "weak") {
        if (refBetween(A, ra, B, rb) || A.tokens[ra] || B.tokens[rb]) differs = false; // an ID vs free text is not comparable
        else if (pp.pair.bonusOnly) differs = A.parts[ra].letters === B.parts[rb].letters; // same kind of ID, another number
        else differs = true;
      }
    } else if (A.role === "amount" && B.role === "amount") {
      const x = A.cents[ra], y = B.cents[rb];
      if (Number.isNaN(x) !== Number.isNaN(y)) differs = true;
      else if (!Number.isNaN(x)) {
        const gap = Math.abs(Math.abs(Math.round(x * pp.ratio)) - Math.abs(y));
        differs = pp.ratio === 1 ? gap > 0 : gap > Math.max(1, Math.abs(y) * 0.001);
      }
    } else if (A.role === "date" && B.role === "date") {
      const x = A.days[ra], y = B.days[rb];
      if (pp.days === 0) differs = Number.isNaN(x) !== Number.isNaN(y) || (!Number.isNaN(x) && x !== y);
    } else if (A.role === "text" && B.role === "text") {
      const x = A.texts[ra], y = B.texts[rb];
      // A name found word for word inside the other value (a bank narration, "Acme Traders" in
      // "NEFT CR-ACME TRADERS PVT LTD-INV1023") is the same party, not a difference.
      differs = x.sorted !== y.sorted && !(x.norm === "" || y.norm === "") && !tokensContained(x.tokens, y.tokens);
      // A name inside a much longer description (a narration with UTRs and bank codes) that is
      // similar enough to have matched is the same party; the rest of the text is not a difference.
      if (differs && Math.abs(x.tokens.length - y.tokens.length) >= 2 && textSimilarity(x, y) >= pp.similarity) differs = false;
    } else if (A.role === "compare" && B.role === "compare") {
      const x = A.values[ra], y = B.values[rb];
      if (x !== y) {
        const nx = parseAmount(x), ny = parseAmount(y);
        if (nx !== null && ny !== null) differs = toCents(nx) !== toCents(ny);
        else differs = x.replace(/\s+/g, " ").toLowerCase() !== y.replace(/\s+/g, " ").toLowerCase();
      }
    }
    if (differs) out.push({ column: pp.diffLabel, a: a.rows[ra][pp.ia] ?? null, b: b.rows[rb][pp.ib] ?? null });
  }
  return out;
}

/**
 * Every word of the shorter token list appears in the longer one. Banks cut long names short,
 * so a word of 4+ letters also counts when one is the start of the other ("enterpr" / "enterprises").
 */
function tokensContained(x: string[], y: string[]): boolean {
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  if (small.length === 0) return false;
  const set = new Set(big);
  return small.every((t) => set.has(t) || big.some((b) => Math.min(b.length, t.length) >= 4 && (b.startsWith(t) || t.startsWith(b))));
}

/** Names of required columns that are empty in row `r` of one side, for "why no partner" reasons. */
function emptyRequired(pairs: PreparedPair[], side: Side, r: number): string[] {
  const out: string[] = [];
  for (const pp of pairs) {
    if (!pp.required) continue;
    const col = side === "a" ? pp.a : pp.b;
    let empty = false;
    if (col.role === "key") empty = !col.keys[r];
    else if (col.role === "amount") empty = Number.isNaN(col.cents[r]);
    else if (col.role === "date") empty = Number.isNaN(col.days[r]);
    else if (col.role === "text") empty = !col.texts[r].norm;
    if (empty) out.push(side === "a" ? pp.pair.a : pp.pair.b);
  }
  return out;
}

function leftoverReason(other: string, near: number | undefined, empty: string[]): string {
  const parts: string[] = [];
  if (empty.length) parts.push(`${empty.join(" and ")} ${empty.length === 1 ? "is" : "are"} empty`);
  else if (near) parts.push(`closest candidate scored ${Math.round(near * 100)}%`);
  return parts.length ? `No partner in ${other} (${parts[0]})` : `No partner in ${other}`;
}

// ------------------------------------------------------------------ manual links

export interface LinkExplanation {
  reason: string;
  diffs: CellDiff[];
  /** Engine score for a one-to-one pair (0 when the rows would never match on their own). */
  confidence: number;
}

/**
 * Explain a link the user made by hand, in the same words the engine uses: compared fields for
 * one row on each side, the totals for several. Ambiguous dates are read the way the full
 * columns are, not just the selected rows.
 */
export function explainLink(a: Table, b: Table, config: MatchConfig, aRows: number[], bRows: number[]): LinkExplanation {
  const orders: OrderOverride = new Map();
  for (const p of config.pairs) {
    if (p.role !== "date") continue;
    const ia = a.columns.indexOf(p.a), ib = b.columns.indexOf(p.b);
    if (ia < 0 || ib < 0) continue;
    const set = p.dateOrder && p.dateOrder !== "auto" ? p.dateOrder : null;
    orders.set(p, { a: set ?? inferColumnOrder(a, ia), b: set ?? inferColumnOrder(b, ib) });
  }
  const sa: Table = { ...a, rows: aRows.map((r) => a.rows[r]) };
  const sb: Table = { ...b, rows: bRows.map((r) => b.rows[r]) };
  const pairs = preparePairs(sa, sb, { ...config, consolidate: null }, [], orders);
  if (aRows.length === 1 && bRows.length === 1) {
    const comps = pairs.filter((pp) => pp.pair.role !== "compare").map((pp) => compareComponent(pp, 0, 0));
    const scored = scorePair(pairs, 0, 0);
    const what = describe(comps);
    return { reason: what ? `Matched by you · ${what}` : "Matched by you", diffs: diffsFor(pairs, sa, sb, 0, 0), confidence: scored ? round(scored.score) : 0 };
  }
  const amount = pairs.find((pp) => pp.pair.role === "amount");
  const parts = [`Matched by you · ${aRows.length} row${aRows.length === 1 ? "" : "s"} in A with ${bRows.length} in B`];
  if (amount) {
    const total = (col: PreparedCol, n: number) => {
      let s = 0;
      for (let r = 0; r < n; r++) {
        const c = (col as AmountCol).cents[r];
        if (!Number.isNaN(c)) s += Math.abs(c);
      }
      return s;
    };
    const ta = total(amount.a, aRows.length), tb = total(amount.b, bRows.length);
    parts.push(ta === tb ? `totals equal (${formatAmount(ta)})` : `totals ${formatAmount(ta)} and ${formatAmount(tb)}, difference ${formatAmount(Math.abs(ta - tb))}`);
  }
  return { reason: parts.join(" · "), diffs: [], confidence: 0 };
}

// ------------------------------------------------------------------ main entry

/**
 * Match table A against table B. Pure and deterministic: the same tables and config
 * always produce the same result.
 */
export function runMatch(a: Table, b: Table, config: MatchConfig, onProgress?: ProgressFn): MatchResult {
  return config.consolidate ? runConsolidated(a, b, config, onProgress) : runMatchCore(a, b, config, onProgress);
}

/**
 * Line-item reports: sum the rows sharing an ID on one side, match the combined rows, then map
 * every result back to all the original rows it stands for.
 */
function runConsolidated(a: Table, b: Table, config: MatchConfig, onProgress?: ProgressFn): MatchResult {
  const { side, column } = config.consolidate!;
  const table = side === "a" ? a : b;
  const plain: MatchConfig = { ...config, consolidate: null };
  const keyIdx = table.columns.indexOf(column);
  if (keyIdx < 0) {
    const res = runMatchCore(a, b, plain, onProgress);
    res.warnings.push(`Rows were not combined: column "${column}" was not found.`);
    return res;
  }
  // Ignore rules for this side apply to the original rows, before combining.
  const { rows: active, ignored } = activeRows(table, side, config);
  const sideRules = (r: MatchConfig["rules"][number]) => r.side === side && (r.kind === "ignoreIfContains" || r.kind === "ignoreIfEmpty");
  const sumCols = new Set<number>();
  for (const p of config.pairs) {
    if (p.role !== "amount" && p.role !== "compare") continue;
    const i = table.columns.indexOf(side === "a" ? p.a : p.b);
    if (i < 0) continue;
    if (p.role === "compare" && !table.rows.every((r) => cellToString(r[i] ?? null) === "" || parseAmount(r[i] ?? null) !== null)) continue;
    sumCols.add(i);
  }
  const groups: number[][] = [];
  const byKey = new Map<string, number[]>();
  for (const r of active) {
    const k = normalizeKeyCell(table.rows[r][keyIdx] ?? null);
    if (!k) {
      groups.push([r]);
      continue;
    }
    const g = byKey.get(k);
    if (g) g.push(r);
    else {
      const ng = [r];
      byKey.set(k, ng);
      groups.push(ng);
    }
  }
  const rows: Cell[][] = groups.map((g) => {
    const row = table.rows[g[0]].slice();
    if (g.length > 1) {
      for (const i of sumCols) {
        let cents = 0, any = false;
        for (const r of g) {
          const v = parseAmount(table.rows[r][i] ?? null);
          if (v !== null) {
            cents += toCents(v);
            any = true;
          }
        }
        row[i] = any ? cents / 100 : null;
      }
    }
    return row;
  });
  const combined: Table = { ...table, rows };
  const res = runMatchCore(side === "a" ? combined : a, side === "b" ? combined : b, { ...plain, rules: config.rules.filter((r) => !sideRules(r)) }, onProgress);
  const multi = groups.filter((g) => g.length > 1);
  const expand = (vs: number[]) => vs.flatMap((v) => groups[v]).sort((x, y) => x - y);
  for (const row of res.rows) {
    const vs = side === "a" ? row.aRows : row.bRows;
    const n = vs.reduce((s, v) => s + (groups[v].length > 1 ? groups[v].length : 0), 0);
    if (side === "a") row.aRows = expand(row.aRows);
    else row.bRows = expand(row.bRows);
    if (n > 0) row.reason = `${n} rows with the same ${column} combined · ${row.reason}`;
  }
  res.rows.sort(
    (x, y) =>
      BUCKET_RANK[x.bucket] - BUCKET_RANK[y.bucket] ||
      (x.aRows[0] ?? Infinity) - (y.aRows[0] ?? Infinity) ||
      (x.bRows[0] ?? Infinity) - (y.bRows[0] ?? Infinity),
  );
  if (side === "a") {
    res.summary.rows_a = a.rows.length;
    res.summary.ignored_a = ignored;
  } else {
    res.summary.rows_b = b.rows.length;
    res.summary.ignored_b = ignored;
  }
  if (multi.length) {
    const lines = multi.reduce((s, g) => s + g.length, 0);
    res.notes.unshift(`${lines.toLocaleString("en-US")} rows in ${side.toUpperCase()} were combined into ${multi.length.toLocaleString("en-US")} by ${column} before matching, adding up their amounts.`);
  }
  return res;
}

function normalizeKeyCell(v: Cell): string {
  return keyParts(v).key;
}

const BUCKET_RANK: Record<Bucket, number> = { matched: 0, matched_diff: 1, grouped: 2, review: 3, only_a: 4, only_b: 5 };

function runMatchCore(a: Table, b: Table, config: MatchConfig, onProgress?: ProgressFn): MatchResult {
  const started = Date.now();
  const progress = onProgress ?? (() => {});
  const warnings: string[] = [];
  const matchT = config.matchThreshold ?? DEFAULT_MATCH_THRESHOLD;
  const reviewT = Math.min(config.reviewThreshold ?? DEFAULT_REVIEW_THRESHOLD, matchT);

  progress(0.02, "Preparing columns");
  const pairs = preparePairs(a, b, config, warnings);
  const scoring = pairs.filter((p) => p.pair.role !== "compare");
  const { rows: rowsA, ignored: ignoredA } = activeRows(a, "a", config);
  const { rows: rowsB, ignored: ignoredB } = activeRows(b, "b", config);

  const keyPairs = scoring.filter((p) => p.pair.role === "key");
  const amountPairs = scoring.filter((p) => p.pair.role === "amount");
  const textPairs = scoring.filter((p) => p.pair.role === "text");
  const datePair = scoring.find((p) => p.pair.role === "date");

  if (scoring.length === 0) warnings.push("No columns are set up for matching, so nothing can be paired.");

  progress(0.08, "Indexing file B");
  const keyIdx = keyPairs.map((pp) => buildKeyIndex(pp, rowsB));
  const amountIdx = amountPairs.map((pp) => buildAmountIndex(pp, rowsB));
  const textIdx = textPairs.map((pp) => new TextIndex(pp.b as TextCol, rowsB, b.rows.length));
  const bruteForce = keyPairs.length + amountPairs.length + textPairs.length === 0 && scoring.length > 0;
  if (bruteForce && rowsA.length * rowsB.length > BRUTE_FORCE_LIMIT) {
    warnings.push("Only date columns are paired and the files are large; add a key, amount or text column to match.");
  }

  const edges: Edge[] = [];
  const scored = new Map<Edge, Scored>();
  const seenEdge = new Set<number>();
  const bestBelow = new Map<string, number>(); // "a:12" -> best score below review
  const nB = b.rows.length;
  const total = rowsA.length || 1;
  const cands = new Set<number>();

  /** Find candidate partners for A row `ra`, score them, and record edges. */
  const collect = (ra: number, useKeys: boolean) => {
    cands.clear();
    let exactKey = false;
    if (useKeys) {
      keyPairs.forEach((pp, k) => {
        const A = pp.a as KeyCol;
        const key = A.keys[ra];
        if (!key) return;
        const hits = keyIdx[k].byKey.get(key);
        if (hits) {
          exactKey = true;
          for (const r of hits) cands.add(r);
        }
        const d = A.digits[ra];
        if (d && (d.length >= 3 || A.parts[ra].rawDigits >= 3)) {
          const same = keyIdx[k].byDigits.get(d);
          if (same && same.length <= DIGIT_POSTING_LIMIT) for (const r of same) cands.add(r);
        }
        if (d.length >= 10 && !A.parts[ra].letters) for (const r of keyIdx[k].byPhone.get(d.slice(-10)) ?? []) cands.add(r);
        // References inside free text, in either direction (an invoice number in a bank narration).
        const lookup = (map: Map<string, number[]>, digits: string) => {
          const hits = map.get(digits);
          if (hits && hits.length <= DIGIT_POSTING_LIMIT) for (const r of hits) cands.add(r);
        };
        if (d && A.simple[ra]) lookup(keyIdx[k].byToken, d);
        const toks = A.tokens[ra];
        if (toks) for (const t of toks) lookup(keyIdx[k].byDigits, t.digits);
      });
    }
    if (!exactKey) {
      amountPairs.forEach((pp, k) => amountCandidates(pp, amountIdx[k], ra, datePair, cands));
      textPairs.forEach((pp, k) => textIdx[k].query((pp.a as TextCol).texts[ra], TEXT_CANDIDATES, cands));
      if (bruteForce && rowsA.length * rowsB.length <= BRUTE_FORCE_LIMIT) for (const rb of rowsB) cands.add(rb);
    }
    for (const rb of cands) {
      const id = ra * nB + rb;
      if (seenEdge.has(id)) continue;
      seenEdge.add(id);
      const s = scorePair(pairs, ra, rb);
      if (!s) continue;
      if (s.score >= reviewT) {
        const e: Edge = { a: ra, b: rb, score: s.score, tie: s.tie };
        scored.set(e, s);
        edges.push(e);
      } else if (s.score > 0) {
        const ka = "a:" + ra, kb = "b:" + rb;
        if (s.score > (bestBelow.get(ka) ?? 0)) bestBelow.set(ka, s.score);
        if (s.score > (bestBelow.get(kb) ?? 0)) bestBelow.set(kb, s.score);
      }
    }
  };

  for (let i = 0; i < rowsA.length; i++) {
    if (i % 2000 === 0) progress(0.1 + 0.6 * (i / total), "Finding candidates");
    collect(rowsA[i], true);
  }

  progress(0.72, "Pairing rows");
  const scoreOf = (e: Edge) => scored.get(e)!;
  const out: MatchRow[] = [];
  const notes: string[] = [];

  /** Re-score candidate edges after a learned adjustment (sign relation, fee ratio). */
  const rescore = (skip?: (e: Edge) => boolean) => {
    for (const e of edges) {
      if (skip?.(e)) continue;
      const s = scorePair(pairs, e.a, e.b);
      if (!s) {
        e.score = 0;
        continue;
      }
      e.score = s.score;
      e.tie = s.tie;
      scored.set(e, s);
    }
  };

  // Directions: learn whether money in has the same sign in both files, then (for pairs that ask
  // for it) rule out a receipt pairing with a payment of the same amount.
  let enforceSign = false;
  for (const pp of amountPairs) {
    pp.signRelation = learnSignRelation(pp, edges, matchT);
    if (pp.signRelation === -1) {
      const cols = pp.pair.a === pp.pair.b ? `The two files' "${pp.pair.a}" columns` : `"${pp.pair.a}" and "${pp.pair.b}"`;
      notes.push(`${cols} record money in and money out with opposite signs (as books and a bank statement do), so directions were compared accordingly.`);
    }
    if (pp.pair.matchSign && pp.signRelation !== 0) enforceSign = true;
  }
  if (enforceSign) rescore();

  const usedA = new Set<number>(), usedB = new Set<number>();
  const commitStrong = (chosen: Edge[]) => {
    for (const e of chosen) {
      usedA.add(e.a);
      usedB.add(e.b);
      const s = scoreOf(e);
      const diffs = diffsFor(pairs, a, b, e.a, e.b);
      out.push({
        bucket: diffs.length ? "matched_diff" : "matched",
        aRows: [e.a],
        bRows: [e.b],
        confidence: round(s.score),
        diffs,
        reason: describe(s.comps),
      });
    }
  };

  // Phase 1a: confident matches anchored by an equal key (invoice no., order id, email).
  const anchoredByKey = (e: Edge) =>
    scoreOf(e).comps.some((c) => c.pp.pair.role === "key" && c.score !== null && c.score >= KEY_CLOSE);
  const anchored = assignOneToOne(edges.filter((e) => e.score >= matchT && anchoredByKey(e)));
  commitStrong(anchored);

  // Learn systematic amount differences (e.g. payouts net of fees) from the anchored pairs,
  // then re-score the remaining candidates with that adjustment.
  let learned = false;
  for (const pp of amountPairs) {
    const r = learnRatio(pp, anchored);
    if (r !== null) {
      pp.ratio = r.ratio;
      // Once the systematic difference is known, the leftover tolerance can be much tighter.
      pp.pct = Math.min(pp.pct, Math.max(0.5, r.spreadPct * 2));
      learned = true;
      notes.push(
        `${pp.pair.b} is consistently ${(r.ratio * 100).toFixed(2)}% of ${pp.pair.a} in rows matched by key, ` +
          `so the other rows were compared after that ${feeText(r.ratio)}.`,
      );
    }
  }
  if (learned) {
    progress(0.76, "Re-checking amounts after fees");
    // Rows already matched by key: refresh their explanation and differences with the fee known.
    for (const row of out) {
      const ra = row.aRows[0], rb = row.bRows[0];
      const s = scorePair(pairs, ra, rb);
      if (!s) continue;
      row.reason = describe(s.comps);
      row.confidence = round(Math.max(row.confidence, s.score));
      row.diffs = diffsFor(pairs, a, b, ra, rb);
      row.bucket = row.diffs.length ? "matched_diff" : "matched";
    }
    rescore((e) => usedA.has(e.a) || usedB.has(e.b));
    // Look again for partners of unmatched rows, now centred on the fee-adjusted amount.
    for (const ra of rowsA) if (!usedA.has(ra)) collect(ra, false);
  }

  // Phase 1b: confident matches among everything else.
  commitStrong(assignOneToOne(edges.filter((e) => e.score >= matchT && !usedA.has(e.a) && !usedB.has(e.b))));

  // Phase 2: groups whose amounts add up (one payment for several invoices, or instalments).
  if (config.groups && amountPairs.length > 0) {
    progress(0.8, "Looking for rows that add up");
    const amountPP = amountPairs[0];
    const sides: Side[] = config.groups.side === "both" ? ["a", "b"] : [config.groups.side];
    for (const groupSide of sides) {
      const found = findGroups(groupSide, amountPP, datePair, textPairs[0], keyPairs[0], rowsA, rowsB, usedA, usedB, config.groups.maxSize, !!config.groups.anyParty);
      for (const row of found) out.push(row);
    }
  }

  // Phase 3: plausible pairs among what is left go to review.
  progress(0.9, "Collecting pairs to review");
  const review = assignOneToOne(edges.filter((e) => e.score >= reviewT && !usedA.has(e.a) && !usedB.has(e.b)));
  for (const e of review) {
    usedA.add(e.a);
    usedB.add(e.b);
    const s = scoreOf(e);
    out.push({
      bucket: "review",
      aRows: [e.a],
      bRows: [e.b],
      confidence: round(s.score),
      diffs: diffsFor(pairs, a, b, e.a, e.b),
      reason: describe(s.comps),
    });
  }

  for (const ra of rowsA) {
    if (usedA.has(ra)) continue;
    out.push({
      bucket: "only_a",
      aRows: [ra],
      bRows: [],
      confidence: 1,
      diffs: [],
      reason: leftoverReason("B", bestBelow.get("a:" + ra), emptyRequired(scoring, "a", ra)),
    });
  }
  for (const rb of rowsB) {
    if (usedB.has(rb)) continue;
    out.push({
      bucket: "only_b",
      aRows: [],
      bRows: [rb],
      confidence: 1,
      diffs: [],
      reason: leftoverReason("A", bestBelow.get("b:" + rb), emptyRequired(scoring, "b", rb)),
    });
  }

  out.sort(
    (x, y) =>
      BUCKET_RANK[x.bucket] - BUCKET_RANK[y.bucket] ||
      (x.aRows[0] ?? Infinity) - (y.aRows[0] ?? Infinity) ||
      (x.bRows[0] ?? Infinity) - (y.bRows[0] ?? Infinity),
  );

  const summary: MatchSummary = {
    matched: 0, matched_diff: 0, grouped: 0, review: 0, only_a: 0, only_b: 0,
    ignored_a: ignoredA, ignored_b: ignoredB, rows_a: a.rows.length, rows_b: b.rows.length,
  };
  for (const r of out) summary[r.bucket]++;
  progress(1, "Done");
  return { rows: out, summary, engineVersion: ENGINE_VERSION, durationMs: Date.now() - started, warnings, notes };
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function findGroups(
  groupSide: Side,
  amountPP: PreparedPair,
  datePair: PreparedPair | undefined,
  textPair: PreparedPair | undefined,
  keyPair: PreparedPair | undefined,
  rowsA: number[],
  rowsB: number[],
  usedA: Set<number>,
  usedB: Set<number>,
  maxSize: number,
  anyParty: boolean,
): MatchRow[] {
  const size = Math.max(2, Math.min(8, Math.round(maxSize)));
  const target = groupSide === "a" ? "b" : "a";
  const targetRows = (target === "a" ? rowsA : rowsB).filter((r) => !(target === "a" ? usedA : usedB).has(r));
  const groupUsed = groupSide === "a" ? usedA : usedB;
  const targetUsed = target === "a" ? usedA : usedB;
  const groupCents = (groupSide === "a" ? amountPP.a : amountPP.b) as AmountCol;
  const targetCents = (target === "a" ? amountPP.a : amountPP.b) as AmountCol;
  const groupDays = datePair ? ((groupSide === "a" ? datePair.a : datePair.b) as DateCol) : null;
  const targetDays = datePair ? ((target === "a" ? datePair.a : datePair.b) as DateCol) : null;
  const groupText = textPair ? ((groupSide === "a" ? textPair.a : textPair.b) as TextCol) : null;
  const targetText = textPair ? ((target === "a" ? textPair.a : textPair.b) as TextCol) : null;
  const window = datePair ? datePair.days : 0;

  // Free group-side rows, split into dated (sorted by date) and undated, so each
  // target only scans rows inside its date window.
  const free = (groupSide === "a" ? rowsA : rowsB).filter((r) => !groupUsed.has(r) && !Number.isNaN(groupCents.cents[r]));
  const dated = groupDays ? free.filter((r) => !Number.isNaN(groupDays.days[r])) : [];
  const undated = groupDays ? free.filter((r) => Number.isNaN(groupDays.days[r])) : free;
  if (groupDays) dated.sort((x, y) => groupDays.days[x] - groupDays.days[y] || x - y);
  const datedDays = groupDays ? dated.map((r) => groupDays.days[r]) : [];
  const SCAN_LIMIT = 1500;
  // With a name column, candidates come from a name index instead of a date scan:
  // the rows of one group almost always belong to the same customer.
  const sideRows = groupSide === "a" ? rowsA : rowsB;
  let sideSize = 0;
  for (const r of sideRows) if (r + 1 > sideSize) sideSize = r + 1; // no Math.max(...rows): it overflows the stack on large files
  // With anyParty (batch deposits) names do not narrow the pool: candidates come from the date window.
  const nameIndex = groupText && !anyParty ? new TextIndex(groupText, free, sideSize) : null;
  const nameHits: number[] = [];
  // Rows whose reference equals the target's key (e.g. both instalments quote INV-1765)
  // join the pool even when the names differ.
  const groupKeys = keyPair ? ((groupSide === "a" ? keyPair.a : keyPair.b) as KeyCol) : null;
  const targetKeys = keyPair ? ((target === "a" ? keyPair.a : keyPair.b) as KeyCol) : null;
  const byKey = new Map<string, number[]>();
  if (groupKeys) {
    for (const r of free) {
      if (groupKeys.keys[r]) push(byKey, "k" + groupKeys.keys[r], r);
      if (groupKeys.digits[r].length >= 3 && groupKeys.simple[r]) push(byKey, "d" + groupKeys.digits[r], r);
      const toks = groupKeys.tokens[r];
      if (toks) for (const d of new Set(toks.map((x) => x.digits))) push(byKey, "t" + d, r);
    }
  }

  const out: MatchRow[] = [];
  const nameSims = new Map<string, Map<string, number>>();
  // Expected sign of group rows relative to the target (opposite for books vs bank).
  const rel = amountPP.signRelation || 1;
  for (const t of targetRows) {
    if (targetUsed.has(t)) continue;
    const tc = targetCents.cents[t];
    if (Number.isNaN(tc) || tc === 0) continue;
    // Compare in B's terms when a fee ratio was learned (B ≈ A × ratio).
    const ratio = amountPP.ratio;
    const tAbs = groupSide === "b" ? Math.round(Math.abs(tc) * ratio) : Math.abs(tc);
    const scale = groupSide === "a" ? ratio : 1;
    // Sums of several rows hit a wide percentage window by chance, so groups use a tight one.
    const allowed = Math.max(amountPP.absCents, Math.round((Math.min(amountPP.pct, 0.5) / 100) * tAbs));
    const td = targetDays ? targetDays.days[t] : NaN;
    const tt = targetText ? targetText.texts[t] : null;

    // Candidate pool: free rows of the same sign, not larger than the target,
    // within the date window, and (if a name column is paired) with a similar name.
    const pool: SubsetCandidate[] = [];
    // Similarity per (target name, group row): one customer's invoices share a name, so targets
    // with the same name reuse it. Bounded so memory stays flat on large files.
    let simCache = tt ? nameSims.get(tt.sorted) : undefined;
    if (tt && !simCache) {
      if (nameSims.size > 2000) nameSims.clear();
      nameSims.set(tt.sorted, (simCache = new Map()));
    }
    const inPool = new Set<number>();
    const keyed = new Set<number>();
    if (targetKeys && groupKeys) {
      if (targetKeys.keys[t]) for (const r of byKey.get("k" + targetKeys.keys[t]) ?? []) keyed.add(r);
      if (targetKeys.simple[t] && targetKeys.digits[t].length >= 3) {
        for (const r of byKey.get("d" + targetKeys.digits[t]) ?? []) keyed.add(r);
        // The target's ID quoted in group rows' text ("…INV 1765…" on both instalments).
        for (const r of byKey.get("t" + targetKeys.digits[t]) ?? []) if (refFound(targetKeys.parts[t], groupKeys.tokens[r]!)) keyed.add(r);
      }
      // Group rows' IDs quoted in the target's text ("Bills 1001,1002").
      const toks = targetKeys.tokens[t];
      if (toks) for (const tok of toks) for (const r of byKey.get("d" + tok.digits) ?? []) if (refFound(groupKeys.parts[r], toks)) keyed.add(r);
      // A row carrying its own ID (an order number compared whole) that nothing on the other side
      // shares is a missing row, not a bundle of unrelated rows that happen to add up.
      if (!keyPair!.pair.bonusOnly && targetKeys.simple[t] && targetKeys.keys[t] && keyed.size === 0) continue;
    }
    const consider = (r: number) => {
      if (groupUsed.has(r) || inPool.has(r)) return;
      const c = groupCents.cents[r];
      const cs = Math.round(Math.abs(c) * scale);
      if (Math.sign(c) * rel !== Math.sign(tc) || cs > tAbs + allowed || c === 0) return;
      let rank = 0;
      if (groupDays && !Number.isNaN(td)) {
        const d = groupDays.days[r];
        if (!Number.isNaN(d)) {
          if (Math.abs(d - td) > window) return;
          rank += Math.abs(d - td);
        }
      }
      if (keyed.has(r)) rank -= 20;
      else if (tt && groupText && tt.norm && !anyParty) {
        const g = groupText.texts[r];
        if (g.norm) {
          let sim = simCache!.get(g.sorted);
          if (sim === undefined) simCache!.set(g.sorted, (sim = textSimilarity(tt, g)));
          if (sim < textPair!.similarity) return;
          rank += (1 - sim) * 10;
        }
      }
      inPool.add(r);
      pool.push({ index: r, cents: cs, rank });
    };
    let found: ReturnType<typeof findSubset> = null;
    if (anyParty && groupDays && !Number.isNaN(td)) {
      // Batch deposits: cheques deposited together sit on the same day or adjacent days in the
      // books, on or before the bank's credit. Search one 2-day cluster at a time, closest first,
      // so each pool stays small (large pools produce exact sums by chance).
      for (let day = td; day >= td - window && !found; day--) {
        pool.length = 0;
        inPool.clear();
        for (let i = lowerBound(datedDays, day - 1); i < dated.length && datedDays[i] <= day; i++) consider(dated[i]);
        if (pool.length < 2) continue;
        pool.sort((x, y) => x.rank - y.rank || x.index - y.index);
        found = findSubset(pool.slice(0, MAX_POOL), tAbs, allowed, 2, size);
        if (!found && pool.length > MAX_POOL) found = findSmallSubsetInLargePool(pool.slice(0, 150), tAbs, allowed, size);
      }
      if (!found) continue;
    } else {
      for (const r of keyed) consider(r);
      let scanned = 0;
      if (nameIndex && tt && tt.norm) {
        nameHits.length = 0;
        nameIndex.query(tt, GROUP_NAME_HITS, nameHits, false);
        for (const r of nameHits) consider(r);
      } else if (groupDays && !Number.isNaN(td)) {
        for (let i = lowerBound(datedDays, td - window); i < dated.length && datedDays[i] <= td + window && scanned < SCAN_LIMIT; i++, scanned++) {
          consider(dated[i]);
        }
      } else {
        for (const r of dated) {
          if (scanned++ >= SCAN_LIMIT) break;
          consider(r);
        }
      }
      if (!(nameIndex && tt && tt.norm)) {
        for (const r of undated) {
          if (scanned++ >= SCAN_LIMIT) break;
          consider(r);
        }
      }
      if (pool.length < 2) continue;
      pool.sort((x, y) => x.rank - y.rank || x.index - y.index);
      found = findSubset(pool.slice(0, MAX_POOL), tAbs, allowed, 2, size);
      if (!found && pool.length > MAX_POOL) found = findSmallSubsetInLargePool(pool.slice(0, 400), tAbs, allowed, size);
      if (!found) continue;
    }
    for (const r of found.indexes) groupUsed.add(r);
    targetUsed.add(t);

    const sameName = tt && groupText ? found.indexes.every((r) => textSimilarity(tt, groupText.texts[r]) >= textPair!.similarity) : false;
    let spread = 0;
    if (groupDays && !Number.isNaN(td)) {
      for (const r of found.indexes) {
        const d = groupDays.days[r];
        if (!Number.isNaN(d)) spread = Math.max(spread, Math.abs(d - td));
      }
    }
    const confidence = Math.min(0.99, (found.diff === 0 ? 0.9 : 0.8) + (sameName ? 0.06 : 0) - Math.min(0.1, spread / 100));
    const n = found.indexes.length;
    const sumText = formatAmount(found.indexes.reduce((s, r) => s + Math.abs(groupCents.cents[r]), 0));
    const reasonParts = [
      `${n} rows in ${groupSide.toUpperCase()} add up to ${sumText}` + (found.diff === 0 ? " (exact)" : ` (off by ${formatAmount(found.diff)})`),
    ];
    if (groupDays && !Number.isNaN(td)) reasonParts.push(`dates within ${spread} day${spread === 1 ? "" : "s"}`);
    if (sameName) reasonParts.push(`same ${textPair!.label}`);
    out.push({
      bucket: "grouped",
      aRows: groupSide === "a" ? found.indexes : [t],
      bRows: groupSide === "a" ? [t] : found.indexes,
      confidence: Math.round(confidence * 1000) / 1000,
      diffs: [],
      reason: reasonParts.join(" · "),
    });
  }
  return out;
}
