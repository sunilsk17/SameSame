/**
 * One-to-one assignment of candidate pairs.
 *
 * Candidates are split into connected components. Small ambiguous components are
 * solved exactly with the Hungarian method (maximum total score); large ones use a
 * deterministic greedy pass. Ties are broken by the edge order supplied by the caller,
 * so the same input always yields the same assignment.
 */

export interface Edge {
  a: number;
  b: number;
  score: number;
  /** Lower is better; used to break score ties (e.g. amount difference, date gap). */
  tie: number;
}

const EXACT_LIMIT = 40;

export function compareEdges(x: Edge, y: Edge): number {
  return y.score - x.score || x.tie - y.tie || x.a - y.a || x.b - y.b;
}

/** Returns the chosen edges, sorted by (a, b). */
export function assignOneToOne(edges: Edge[]): Edge[] {
  if (edges.length === 0) return [];
  // Union-find over A nodes (keys a) and B nodes (keys ~b) via maps.
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const add = (x: number) => {
    if (!parent.has(x)) parent.set(x, x);
  };
  const nodeA = (a: number) => a * 2;
  const nodeB = (b: number) => b * 2 + 1;
  for (const e of edges) {
    const x = nodeA(e.a), y = nodeB(e.b);
    add(x);
    add(y);
    const rx = find(x), ry = find(y);
    if (rx !== ry) parent.set(rx < ry ? ry : rx, rx < ry ? rx : ry);
  }
  const comps = new Map<number, Edge[]>();
  for (const e of edges) {
    const r = find(nodeA(e.a));
    let list = comps.get(r);
    if (!list) comps.set(r, (list = []));
    list.push(e);
  }

  const chosen: Edge[] = [];
  const roots = [...comps.keys()].sort((x, y) => x - y);
  for (const r of roots) {
    const list = comps.get(r)!;
    if (list.length === 1) {
      chosen.push(list[0]);
      continue;
    }
    const as = [...new Set(list.map((e) => e.a))].sort((x, y) => x - y);
    const bs = [...new Set(list.map((e) => e.b))].sort((x, y) => x - y);
    if (as.length === 1 || bs.length === 1) {
      chosen.push(list.slice().sort(compareEdges)[0]);
    } else if (as.length <= EXACT_LIMIT && bs.length <= EXACT_LIMIT) {
      for (const e of hungarianComponent(list, as, bs)) chosen.push(e);
    } else {
      for (const e of greedy(list)) chosen.push(e); // a component can hold every row: no spread
    }
  }
  return chosen.sort((x, y) => x.a - y.a || x.b - y.b);
}

function greedy(list: Edge[]): Edge[] {
  const sorted = list.slice().sort(compareEdges);
  const usedA = new Set<number>(), usedB = new Set<number>();
  const out: Edge[] = [];
  for (const e of sorted) {
    if (usedA.has(e.a) || usedB.has(e.b)) continue;
    usedA.add(e.a);
    usedB.add(e.b);
    out.push(e);
  }
  return out;
}

function hungarianComponent(list: Edge[], as: number[], bs: number[]): Edge[] {
  // Rows = smaller side so the solver's n <= m precondition holds.
  const transpose = as.length > bs.length;
  const rows = transpose ? bs : as;
  const cols = transpose ? as : bs;
  const rowIdx = new Map(rows.map((v, i) => [v, i]));
  const colIdx = new Map(cols.map((v, i) => [v, i]));
  const n = rows.length, m = cols.length;
  const NO_EDGE = 2;
  const cost: number[][] = Array.from({ length: n }, () => new Array(m).fill(NO_EDGE));
  const edgeAt: (Edge | undefined)[][] = Array.from({ length: n }, () => new Array(m).fill(undefined));
  // Tiny tie-break term keeps the optimum unique and deterministic.
  const sorted = list.slice().sort(compareEdges);
  sorted.forEach((e, rank) => {
    const i = rowIdx.get(transpose ? e.b : e.a)!;
    const j = colIdx.get(transpose ? e.a : e.b)!;
    const c = 1 - e.score + rank * 1e-9;
    if (c < cost[i][j]) {
      cost[i][j] = c;
      edgeAt[i][j] = e;
    }
  });
  const assignment = hungarian(cost, n, m);
  const out: Edge[] = [];
  for (let i = 0; i < n; i++) {
    const j = assignment[i];
    if (j >= 0 && edgeAt[i][j]) out.push(edgeAt[i][j]!);
  }
  return out;
}

/** Minimum-cost assignment for an n x m matrix with n <= m. Returns column per row. */
export function hungarian(cost: number[][], n: number, m: number): number[] {
  const INF = Number.POSITIVE_INFINITY;
  const u = new Array(n + 1).fill(0);
  const v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0);
  const way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(m + 1).fill(INF);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const ans = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j] > 0) ans[p[j] - 1] = j - 1;
  return ans;
}
