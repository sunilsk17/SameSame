/**
 * String similarity built on a banded Levenshtein distance.
 *
 * Jaro–Winkler was rejected for names: its prefix bonus rates "Anita Shah" and
 * "Anil Shah" as 0.92 similar, which would merge different people. Edit-distance
 * ratios plus token-order and token-set variants are stricter and still forgive typos.
 */

let rowA = new Uint32Array(64);
let rowB = new Uint32Array(64);

/**
 * Levenshtein distance, giving up once it exceeds `max` (returns max + 1).
 * Uses Ukkonen's band so the cost is O(max * min(len)) rather than O(n * m).
 */
export function levenshtein(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (a.length > b.length) [a, b] = [b, a];
  const n = a.length, m = b.length;
  if (m - n > max) return max + 1;
  if (n === 0) return m;
  if (rowA.length < m + 1) {
    rowA = new Uint32Array(m + 1);
    rowB = new Uint32Array(m + 1);
  }
  let prev = rowA, cur = rowB;
  for (let j = 0; j <= m; j++) prev[j] = j;
  const band = Number.isFinite(max) ? max : m;
  for (let i = 1; i <= n; i++) {
    const lo = Math.max(1, i - band), hi = Math.min(m, i + band);
    cur[0] = i;
    if (lo > 1) cur[lo - 1] = band + 1;
    let rowMin = lo === 1 ? i : band + 1;
    const ca = a.charCodeAt(i - 1);
    for (let j = lo; j <= hi; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      const v = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (hi < m) cur[hi + 1] = band + 1;
    if (rowMin > max) return max + 1;
    const t = prev; prev = cur; cur = t;
  }
  const d = prev[m];
  return d > max ? max + 1 : d;
}

let osa0 = new Uint32Array(66), osa1 = new Uint32Array(66), osa2 = new Uint32Array(66);

/**
 * Optimal-string-alignment distance: like Levenshtein, but swapping two adjacent
 * characters ("Nair" -> "Nari") costs 1 instead of 2. Gives up above `max`.
 */
export function osaDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  if (n === 0) return m;
  if (m === 0) return n;
  if (osa0.length < m + 1) {
    osa0 = new Uint32Array(m + 1);
    osa1 = new Uint32Array(m + 1);
    osa2 = new Uint32Array(m + 1);
  }
  let prev2 = osa0, prev = osa1, cur = osa2;
  for (let j = 0; j <= m; j++) prev[j] = j;
  // Ukkonen's band: cells further than `max` from the diagonal cannot be within `max`.
  const band = Number.isFinite(max) ? max : Math.max(n, m);
  const OUT = band + 2;
  let prevMin = 0;
  for (let i = 1; i <= n; i++) {
    const lo = Math.max(1, i - band), hi = Math.min(m, i + band);
    cur[0] = i;
    if (lo > 1) cur[lo - 1] = OUT;
    if (hi < m) cur[hi + 1] = OUT;
    let rowMin = lo === 1 ? i : OUT;
    const ca = a.charCodeAt(i - 1);
    for (let j = lo; j <= hi; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let v = prev[j] + 1;
      const ins = cur[j - 1] + 1;
      if (ins < v) v = ins;
      const sub = prev[j - 1] + cost;
      if (sub < v) v = sub;
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        const tr = prev2[j - 2] + 1;
        if (tr < v) v = tr;
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    // A transposition can reach back two rows, so stop only when two rows exceed max.
    if (rowMin > max && prevMin > max) return max + 1;
    prevMin = rowMin;
    const t = prev2; prev2 = prev; prev = cur; cur = t;
  }
  return prev[m] > max ? max + 1 : prev[m];
}

/** 1 - distance / longer length, or 0 if below `floor`. Transpositions count as one edit. */
export function ratio(a: string, b: string, floor = 0): number {
  if (a === b) return 1;
  const len = Math.max(a.length, b.length);
  if (len === 0) return 1;
  const max = Math.floor(len * (1 - floor));
  const d = len <= 64 ? osaDistance(a, b, max) : levenshtein(a, b, max);
  if (d > max) return 0;
  return 1 - d / len;
}

/** Sorted character-bigram codes of a string, for fast Dice similarity. */
export function bigrams(s: string): Uint32Array {
  if (s.length < 2) return new Uint32Array(0);
  const out = new Uint32Array(s.length - 1);
  for (let i = 0; i + 1 < s.length; i++) out[i] = (s.charCodeAt(i) << 16) | s.charCodeAt(i + 1);
  return out.sort();
}

/** Dice coefficient of two sorted bigram arrays (multiset intersection). */
export function dice(x: Uint32Array, y: Uint32Array): number {
  if (x.length === 0 || y.length === 0) return 0;
  let i = 0, j = 0, inter = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      inter++;
      i++;
      j++;
    } else if (x[i] < y[j]) i++;
    else j++;
  }
  return (2 * inter) / (x.length + y.length);
}

export interface PreparedText {
  norm: string;
  tokens: string[];
  sorted: string;
  /** Bigrams of `sorted`, used to rank blocking candidates cheaply. */
  grams?: Uint32Array;
}

/**
 * Similarity of two prepared strings in 0..1:
 * the best of the plain ratio, the token-sorted ratio ("Kumar Ravi" = "Ravi Kumar"),
 * and a token-set ratio that forgives extra words when at least two words are shared.
 */
export function textSimilarity(a: PreparedText, b: PreparedText, floor = 0.4): number {
  if (!a.norm || !b.norm) return 0;
  if (a.norm === b.norm || a.sorted === b.sorted) return 1;
  let best = ratio(a.norm, b.norm, floor);
  if (best >= 0.999) return best;
  best = Math.max(best, ratio(a.sorted, b.sorted, floor));
  if (a.tokens.length > 1 && b.tokens.length > 1) {
    const setB = new Set(b.tokens);
    const inter = a.tokens.filter((t) => setB.has(t));
    if (inter.length >= 2) {
      const setA = new Set(a.tokens);
      const common = [...new Set(inter)].sort().join(" ");
      const restA = a.tokens.filter((t) => !setB.has(t)).sort().join(" ");
      const restB = b.tokens.filter((t) => !setA.has(t)).sort().join(" ");
      const t1 = restA ? `${common} ${restA}` : common;
      const t2 = restB ? `${common} ${restB}` : common;
      const setScore = Math.max(ratio(common, t1, floor), ratio(common, t2, floor), ratio(t1, t2, floor));
      best = Math.max(best, setScore * 0.95);
    }
  }
  // A name inside a longer description (a bank narration "NEFT CR-…-SILVER MOOTORS-INV2089-…"):
  // compare the name with every run of the same number of consecutive words, forgiving typos.
  const [s, l] = a.tokens.length <= b.tokens.length ? [a, b] : [b, a];
  const k = s.tokens.length;
  if (k >= 2 && l.tokens.length - k >= 2 && best < 0.95) {
    const needle = s.tokens.join(" ");
    const first = s.tokens[0].slice(0, 2), last = s.tokens[k - 1].slice(0, 2);
    for (let i = 0; i + k <= l.tokens.length; i++) {
      // Typos rarely touch the first two letters: skip windows that do not line up at either end.
      if (!l.tokens[i].startsWith(first) && !l.tokens[i + k - 1].startsWith(last)) continue;
      const w = ratio(needle, l.tokens.slice(i, i + k).join(" "), floor) * 0.95;
      if (w > best) best = w;
    }
  }
  return best;
}
