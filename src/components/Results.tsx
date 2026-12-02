"use client";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { cellToString } from "@/lib/engine/normalize";
import type { Bucket, Cell, MatchConfig, MatchResult, MatchRow, Table } from "@/lib/engine/types";
import type { Decision } from "@/lib/io/export";
import { BUCKET_ORDER, BUCKET_STYLE, bucketHelp, bucketLabel } from "./buckets";
import { Button } from "./ui";

interface Props {
  result: MatchResult;
  config: MatchConfig;
  a: Table;
  b: Table;
  labelA: string;
  labelB: string;
  decisions: Map<number, Decision>;
  onDecide: (index: number, d: Decision | null) => void;
}

const LINE = 30;
const COL_W = 140;

function fmt(v: Cell): string {
  return cellToString(v);
}

function diffLabel(p: { a: string; b: string }) {
  return p.a === p.b ? p.a : `${p.a} ↔ ${p.b}`;
}

/** Counts per bucket after review decisions. */
export function effectiveCounts(result: MatchResult, decisions: Map<number, Decision>): Record<Bucket, number> {
  const c = Object.fromEntries(BUCKET_ORDER.map((b) => [b, 0])) as Record<Bucket, number>;
  result.rows.forEach((r, i) => {
    const d = decisions.get(i);
    if (r.bucket === "review" && d === "accepted") c[r.diffs.length ? "matched_diff" : "matched"]++;
    else if (r.bucket === "review" && d === "rejected") {
      c.only_a += r.aRows.length;
      c.only_b += r.bRows.length;
    } else c[r.bucket]++;
  });
  return c;
}

export function Results({ result, config, a, b, labelA, labelB, decisions, onDecide }: Props) {
  const counts = useMemo(() => effectiveCounts(result, decisions), [result, decisions]);
  const firstNonEmpty = BUCKET_ORDER.find((k) => result.summary[k] > 0) ?? "matched";
  const [tab, setTab] = useState<Bucket>(firstNonEmpty);
  const [allColumns, setAllColumns] = useState(false);
  const [focus, setFocus] = useState(0);

  useEffect(() => setTab(firstNonEmpty), [result, firstNonEmpty]);

  // Row indexes (into result.rows) shown in the current tab. Review keeps decided rows visible.
  const visible = useMemo(() => {
    const out: number[] = [];
    result.rows.forEach((r, i) => {
      if (r.bucket === tab) out.push(i);
    });
    return out;
  }, [result, tab]);

  // Columns: each pair's A and B side by side, then (optionally) every other column.
  type Col = { side: "a" | "b"; name: string; idx: number; pair: number };
  const cols: Col[] = [];
  const seen = new Set<string>();
  const addCol = (side: "a" | "b", name: string, pair: number) => {
    const key = side + name;
    const idx = (side === "a" ? a : b).columns.indexOf(name);
    if (idx < 0 || seen.has(key)) return;
    seen.add(key);
    cols.push({ side, name, idx, pair });
  };
  config.pairs.forEach((p, i) => {
    addCol("a", p.a, i);
    addCol("b", p.b, i);
  });
  if (allColumns || cols.length === 0) {
    a.columns.forEach((c) => addCol("a", c, -1));
    b.columns.forEach((c) => addCol("b", c, -1));
  }
  const shown = cols.filter((c) => (tab === "only_a" ? c.side === "a" : tab === "only_b" ? c.side === "b" : true));

  const scroller = useRef<HTMLDivElement>(null);
  const lines = (r: MatchRow) => Math.max(1, r.aRows.length, r.bRows.length);
  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => lines(result.rows[visible[i]]) * LINE + 34,
    overscan: 8,
  });
  useEffect(() => {
    virtualizer.measure();
    setFocus(0);
    scroller.current?.scrollTo({ top: 0 });
  }, [tab, allColumns, virtualizer]);

  const onKey = (e: React.KeyboardEvent) => {
    if (tab !== "review" || visible.length === 0) return;
    const k = e.key.toLowerCase();
    if (k === "j" || e.key === "ArrowDown") setFocus((f) => Math.min(visible.length - 1, f + 1));
    else if (k === "k" || e.key === "ArrowUp") setFocus((f) => Math.max(0, f - 1));
    else if (k === "a") onDecide(visible[focus], "accepted");
    else if (k === "r") onDecide(visible[focus], "rejected");
    else if (k === "u") onDecide(visible[focus], null);
    else return;
    e.preventDefault();
    if (k === "a" || k === "r") setFocus((f) => Math.min(visible.length - 1, f + 1));
  };
  useEffect(() => {
    if (tab === "review") virtualizer.scrollToIndex(focus, { align: "auto" });
  }, [focus, tab, virtualizer]);

  const firstCol = tab === "review" ? 164 : 104;
  const gridCols = `${firstCol}px minmax(220px, 1.2fr) repeat(${shown.length}, ${COL_W}px)`;
  const minWidth = firstCol + 240 + shown.length * COL_W;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" role="tablist" aria-label="Result groups">
        {BUCKET_ORDER.map((k) => {
          const s = BUCKET_STYLE[k];
          const active = tab === k;
          return (
            <button
              key={k}
              role="tab"
              aria-selected={active}
              data-testid={`tile-${k}`}
              onClick={() => setTab(k)}
              className={`rounded-xl border p-3 text-left transition ${active ? `border-transparent ring-2 ${s.ring} ${s.soft}` : "border-line bg-surface hover:bg-surface-2"}`}
            >
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden="true" />
                <span className="truncate">{bucketLabel(k, labelA, labelB)}</span>
              </div>
              <div className={`mt-1 text-2xl font-semibold tabular ${s.text}`} data-testid={`count-${k}`}>
                {counts[k].toLocaleString("en-US")}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted">{bucketHelp(tab, labelA, labelB)}</p>
        <label className="ml-auto flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={allColumns} onChange={(e) => setAllColumns(e.target.checked)} />
          Show all columns
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-muted">Nothing here.</p>
      ) : (
        <div
          ref={scroller}
          tabIndex={0}
          onKeyDown={onKey}
          data-testid="results-grid"
          className="h-[560px] overflow-auto rounded-xl border border-line bg-surface"
          role="table"
          aria-label={bucketLabel(tab, labelA, labelB)}
          aria-rowcount={visible.length}
        >
          <div style={{ minWidth }}>
            <div role="row" className="sticky top-0 z-10 grid border-b border-line bg-surface-2 text-xs font-medium text-muted" style={{ gridTemplateColumns: gridCols }}>
              <div role="columnheader" className="px-3 py-2">
                {tab === "review" ? "Decision" : "Confidence"}
              </div>
              <div role="columnheader" className="px-3 py-2">
                Why
              </div>
              {shown.map((c, k) => (
                <div
                  role="columnheader"
                  key={c.side + c.name}
                  className={`truncate px-3 py-2 ${c.side === "a" || k === 0 ? "border-l border-line" : ""}`}
                  title={`${c.side === "a" ? labelA : labelB}: ${c.name}`}
                >
                  <span className="mr-1 rounded bg-accent-soft px-1 text-[10px] font-semibold text-accent">{c.side.toUpperCase()}</span>
                  {c.name}
                </div>
              ))}
            </div>
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((v) => {
                const index = visible[v.index];
                const r = result.rows[index];
                const n = lines(r);
                const diffCols = new Set(r.diffs.map((d) => d.column));
                const diffPairs = new Set(config.pairs.map((p, i) => (diffCols.has(diffLabel(p)) ? i : -1)).filter((i) => i >= 0));
                const decision = decisions.get(index);
                const focused = tab === "review" && v.index === focus;
                return (
                  <div
                    key={v.key}
                    role="row"
                    data-testid="result-row"
                    className={`absolute left-0 right-0 grid border-b border-line text-sm ${focused ? "bg-accent-soft" : ""}`}
                    style={{ transform: `translateY(${v.start}px)`, height: v.size, gridTemplateColumns: gridCols }}
                  >
                    <div role="cell" className="flex flex-col justify-center gap-1 px-3">
                      {tab === "review" ? (
                        <div className="flex gap-1">
                          <Button
                            className={`!px-2 !py-1 text-xs ${decision === "accepted" ? "!bg-b-matched !text-white" : ""}`}
                            onClick={() => onDecide(index, decision === "accepted" ? null : "accepted")}
                            aria-pressed={decision === "accepted"}
                          >
                            Accept
                          </Button>
                          <Button
                            className={`!px-2 !py-1 text-xs ${decision === "rejected" ? "!bg-b-only-a !text-white" : ""}`}
                            onClick={() => onDecide(index, decision === "rejected" ? null : "rejected")}
                            aria-pressed={decision === "rejected"}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="tabular text-muted">{tab === "only_a" || tab === "only_b" ? "—" : `${Math.round(r.confidence * 100)}%`}</span>
                      )}
                    </div>
                    <div role="cell" className="flex items-center px-3 py-1 text-xs leading-snug text-muted">
                      <span className="line-clamp-3">{r.reason}</span>
                    </div>
                    {shown.map((c, k) => {
                      const rowsOf = c.side === "a" ? r.aRows : r.bRows;
                      const table = c.side === "a" ? a : b;
                      const differs = c.pair >= 0 && diffPairs.has(c.pair);
                      return (
                        <div
                          role="cell"
                          key={c.side + c.name}
                          className={`flex flex-col justify-center px-3 ${c.side === "a" || k === 0 ? "border-l border-line" : ""} ${differs ? "bg-b-diff-soft" : ""}`}
                        >
                          {Array.from({ length: n }, (_, li) => {
                            const row = rowsOf[li];
                            const text = row !== undefined ? fmt(table.rows[row][c.idx]) : "";
                            return (
                              <span key={li} className="truncate leading-[30px] tabular" title={text}>
                                {text}
                              </span>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {tab === "review" && visible.length > 0 ? (
        <p className="text-xs text-muted">Keyboard: J/K or arrows to move, A to accept, R to reject, U to undo. Click the table first.</p>
      ) : null}
    </div>
  );
}
