/**
 * Derived columns added when a file is loaded.
 *
 * Bank statements and ledgers split money into two columns ("Withdrawal Amt." / "Deposit Amt.",
 * "Debit" / "Credit", "Paid out" / "Paid in"). Matching needs one signed amount, so when two such
 * columns are found and a row almost never fills both, a column "Net amount (in − out)" is added.
 * It is a normal, visible column: it shows in the column pickers and in the export.
 *
 * Pure and deterministic, like the rest of the engine.
 */
import { cellToString, parseAmount, toCents } from "./normalize";
import { normalizeHeader } from "./profile";
import type { Cell, Table } from "./types";

/** [money-in pattern, money-out pattern]; the first match decides the pair's orientation. */
const PAIRS: [RegExp, RegExp][] = [
  [/\bdeposits?\b|\bdeposit amt\b/, /\bwithdrawals?\b|\bwithdrawal amt\b/],
  [/\bcredits?\b|\bcr\b|\bcredit amount\b/, /\bdebits?\b|\bdr\b|\bdebit amount\b/],
  [/\bpaid in\b|\bmoney in\b|\bin\b|\binflows?\b/, /\bpaid out\b|\bmoney out\b|\bout\b|\boutflows?\b/],
  [/\breceipts?\b|\breceived\b/, /\bpayments?\b|\bpaid\b/],
];

/** Headers that look like money but are running balances, never a transaction amount. */
const NOT_A_FLOW = /balance|closing|opening|limit|available/;

export interface DerivedInfo {
  name: string;
  in: string;
  out: string;
}

export function derivedName(inCol: string, outCol: string): string {
  return `Net amount (${inCol} − ${outCol})`;
}

function amountShare(table: Table, idx: number): { share: number; filled: number } {
  let filled = 0, ok = 0;
  for (const row of table.rows) {
    const v = row[idx] ?? null;
    if (cellToString(v) === "") continue;
    filled++;
    if (parseAmount(v) !== null) ok++;
  }
  return { share: filled ? ok / filled : 0, filled };
}

/** Find a money-in / money-out column pair whose values are mostly mutually exclusive per row. */
export function findSplitAmounts(table: Table): { in: number; out: number } | null {
  const headers = table.columns.map(normalizeHeader);
  for (const [reIn, reOut] of PAIRS) {
    const ins = headers.map((h, i) => (reIn.test(h) && !NOT_A_FLOW.test(h) ? i : -1)).filter((i) => i >= 0);
    const outs = headers.map((h, i) => (reOut.test(h) && !NOT_A_FLOW.test(h) ? i : -1)).filter((i) => i >= 0);
    for (const i of ins) {
      for (const o of outs) {
        if (i === o) continue;
        const si = amountShare(table, i), so = amountShare(table, o);
        if (si.filled === 0 || so.filled === 0 || si.share < 0.9 || so.share < 0.9) continue;
        let both = 0, either = 0;
        for (const row of table.rows) {
          const x = parseAmount(row[i] ?? null), y = parseAmount(row[o] ?? null);
          const hx = x !== null && x !== 0, hy = y !== null && y !== 0;
          if (hx || hy) either++;
          if (hx && hy) both++;
        }
        if (either > 0 && both / either <= 0.05) return { in: i, out: o };
      }
    }
  }
  return null;
}

/**
 * Add derived columns to a table (returns a new table; the input is not modified).
 * `derived` lists what was added, so the UI can explain it.
 */
export function addDerivedColumns(table: Table): { table: Table; derived: DerivedInfo[] } {
  const split = findSplitAmounts(table);
  if (!split) return { table, derived: [] };
  const name = derivedName(table.columns[split.in], table.columns[split.out]);
  if (table.columns.includes(name)) return { table, derived: [] };
  const rows: Cell[][] = table.rows.map((row) => {
    const x = parseAmount(row[split.in] ?? null), y = parseAmount(row[split.out] ?? null);
    const net = x === null && y === null ? null : (toCents(x ?? 0) - toCents(y ?? 0)) / 100;
    return [...row, net];
  });
  return {
    table: { ...table, columns: [...table.columns, name], rows, derived: [...(table.derived ?? []), name] },
    derived: [{ name, in: table.columns[split.in], out: table.columns[split.out] }],
  };
}
