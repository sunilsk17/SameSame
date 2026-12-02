/**
 * Find a subset of candidate amounts (integer cents) whose sum is within `allowed`
 * of `target`, using meet-in-the-middle over at most 24 candidates.
 *
 * Preference order for the returned subset: smallest |difference|, then fewest
 * rows, then lowest `rank` sum (callers rank candidates by closeness), then the
 * lexicographically smallest index list. Deterministic for a given input.
 */

export interface SubsetCandidate {
  index: number;
  cents: number;
  /** Lower is closer (e.g. date distance). */
  rank: number;
}

export interface SubsetResult {
  indexes: number[];
  diff: number;
}

export const MAX_POOL = 24;

interface Half {
  sum: number;
  size: number;
  rank: number;
  mask: number;
}

function enumerate(items: SubsetCandidate[], maxSize: number): Half[] {
  const out: Half[] = [];
  const n = items.length;
  const total = 1 << n;
  for (let mask = 0; mask < total; mask++) {
    let size = 0, sum = 0, rank = 0;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        size++;
        if (size > maxSize) break;
        sum += items[i].cents;
        rank += items[i].rank;
      }
    }
    if (size <= maxSize) out.push({ sum, size, rank, mask });
  }
  return out;
}

export function findSubset(
  pool: SubsetCandidate[],
  target: number,
  allowed: number,
  minSize: number,
  maxSize: number,
): SubsetResult | null {
  const items = pool.slice(0, MAX_POOL);
  if (items.length < minSize) return null;
  const mid = Math.floor(items.length / 2);
  const left = items.slice(0, mid);
  const right = items.slice(mid);
  const L = enumerate(left, maxSize);
  const R = enumerate(right, maxSize).sort((x, y) => x.sum - y.sum || x.size - y.size || x.rank - y.rank);
  const sums = R.map((r) => r.sum);

  let best: { diff: number; size: number; rank: number; idx: number[] } | null = null;
  const consider = (l: Half, r: Half) => {
    const size = l.size + r.size;
    if (size < minSize || size > maxSize) return;
    const diff = Math.abs(l.sum + r.sum - target);
    if (diff > allowed) return;
    const rank = l.rank + r.rank;
    if (best && (diff > best.diff || (diff === best.diff && (size > best.size || (size === best.size && rank > best.rank))))) return;
    const idx: number[] = [];
    for (let i = 0; i < left.length; i++) if (l.mask & (1 << i)) idx.push(left[i].index);
    for (let i = 0; i < right.length; i++) if (r.mask & (1 << i)) idx.push(right[i].index);
    idx.sort((x, y) => x - y);
    if (best && diff === best.diff && size === best.size && rank === best.rank && compareLex(idx, best.idx) >= 0) return;
    best = { diff, size, rank, idx };
  };

  for (const l of L) {
    const lo = target - allowed - l.sum;
    const hi = target + allowed - l.sum;
    let k = lowerBound(sums, lo);
    let scanned = 0;
    while (k < R.length && R[k].sum <= hi && scanned < 256) {
      consider(l, R[k]);
      k++;
      scanned++;
    }
  }
  if (!best) return null;
  const b = best as { diff: number; idx: number[] };
  return { indexes: b.idx, diff: b.diff };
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

function compareLex(x: number[], y: number[]): number {
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

/**
 * Fallback for large pools (a customer with many open invoices): search every pair, and
 * every triple when the pool is small enough, for a sum within `allowed` of `target`.
 * Same preference order as findSubset.
 */
export function findSmallSubsetInLargePool(
  pool: SubsetCandidate[],
  target: number,
  allowed: number,
  maxSize: number,
): SubsetResult | null {
  const items = pool.slice().sort((x, y) => x.cents - y.cents || x.index - y.index);
  const n = items.length;
  let best: { diff: number; size: number; rank: number; idx: number[] } | null = null;
  const offer = (idx: number[], sum: number, rank: number) => {
    const diff = Math.abs(sum - target);
    if (diff > allowed) return;
    const size = idx.length;
    const sortedIdx = idx.slice().sort((x, y) => x - y);
    if (
      !best ||
      diff < best.diff ||
      (diff === best.diff && (size < best.size || (size === best.size && (rank < best.rank || (rank === best.rank && compareLex(sortedIdx, best.idx) < 0)))))
    ) {
      best = { diff, size, rank, idx: sortedIdx };
    }
  };
  // pairs: two pointers over amounts
  for (let i = 0, j = n - 1; i < j; ) {
    const sum = items[i].cents + items[j].cents;
    if (sum < target - allowed) i++;
    else if (sum > target + allowed) j--;
    else {
      // every k in (i, j] with a sum in range is a candidate; scan the small band
      for (let k = j; k > i && items[i].cents + items[k].cents >= target - allowed; k--) {
        if (items[i].cents + items[k].cents <= target + allowed) offer([items[i].index, items[k].index], items[i].cents + items[k].cents, items[i].rank + items[k].rank);
      }
      i++;
    }
  }
  if (maxSize >= 3 && n <= 150) {
    for (let a = 0; a < n - 2; a++) {
      for (let i = a + 1, j = n - 1; i < j; ) {
        const sum = items[a].cents + items[i].cents + items[j].cents;
        if (sum < target - allowed) i++;
        else if (sum > target + allowed) j--;
        else {
          offer([items[a].index, items[i].index, items[j].index], sum, items[a].rank + items[i].rank + items[j].rank);
          i++;
        }
      }
    }
  }
  if (!best) return null;
  const b = best as { diff: number; idx: number[] };
  return { indexes: b.idx, diff: b.diff };
}
