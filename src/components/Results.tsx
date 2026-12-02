"use client";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { cellToString, formatAmount, parseAmount, toCents } from "@/lib/engine/normalize";
import type { Bucket, MatchConfig, Table } from "@/lib/engine/types";
import { countBuckets, type Decision, type EffectiveRow, type RowRef } from "@/lib/review";
import { BUCKET_ORDER, BUCKET_STYLE, bucketHelp, bucketLabel } from "./buckets";
import { Button, NumberField } from "./ui";

interface Props {
  /** Changes on every new run, so the view starts again on the first non-empty tab. */
  runId: number;
  /** The result with the user's changes applied (see lib/review). */
  rows: EffectiveRow[];
  config: MatchConfig;
  a: Table;
  b: Table;
  labelA: string;
  labelB: string;
  decisions: ReadonlyMap<number, Decision>;
  onDecide: (index: number, d: Decision | null) => void;
  onDecideAll: (minConfidence: number, rejectRest: boolean) => void;
  onUnmatch: (ref: RowRef) => void;
  onLink: (aRows: number[], bRows: number[]) => void;
}

const LINE = 30;
const COL_W = 140;
const LINKED: Bucket[] = ["matched", "matched_diff", "grouped"];

function diffLabel(p: { a: string; b: string }) {
  return p.a === p.b ? p.a : `${p.a} ↔ ${p.b}`;
}

const rowKey = (r: EffectiveRow) => `${r.ref.kind}:${r.ref.index}:${r.ref.kind === "split" ? r.ref.side + r.ref.row : ""}`;

export function Results({ runId, rows, config, a, b, labelA, labelB, decisions, onDecide, onDecideAll, onUnmatch, onLink }: Props) {
  const counts = useMemo(() => countBuckets(rows), [rows]);
  const firstNonEmpty = BUCKET_ORDER.find((k) => counts[k] > 0) ?? "matched";
  const [tab, setTab] = useState<Bucket>(firstNonEmpty);
  const [allColumns, setAllColumns] = useState(false);
  const [focus, setFocus] = useState(0);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [selA, setSelA] = useState<Set<number>>(new Set());
  const [selB, setSelB] = useState<Set<number>>(new Set());
  const [bulkMin, setBulkMin] = useState(90);

  // A new run starts on its first non-empty tab; edits to the same run keep the current tab.
  const firstTab = useRef(firstNonEmpty);
  firstTab.current = firstNonEmpty;
  useEffect(() => {
    setTab(firstTab.current);
    setQuery("");
  }, [runId]);

  // Selections only hold rows that are still unmatched.
  useEffect(() => {
    const freeA = new Set(rows.filter((r) => r.bucket === "only_a").map((r) => r.aRows[0]));
    const freeB = new Set(rows.filter((r) => r.bucket === "only_b").map((r) => r.bRows[0]));
    setSelA((s) => (([...s].every((x) => freeA.has(x)) ? s : new Set([...s].filter((x) => freeA.has(x))))));
    setSelB((s) => (([...s].every((x) => freeB.has(x)) ? s : new Set([...s].filter((x) => freeB.has(x))))));
  }, [rows]);

  const inTab = useMemo(() => rows.filter((r) => r.bucket === tab), [rows, tab]);
  const visible = useMemo(() => {
    if (!deferredQuery) return inTab;
    const text = (r: EffectiveRow) => {
      const parts = [r.reason];
      for (const x of r.aRows) for (const c of a.rows[x]) parts.push(cellToString(c));
      for (const x of r.bRows) for (const c of b.rows[x]) parts.push(cellToString(c));
      return parts.join("\u0001").toLowerCase();
    };
    return inTab.filter((r) => text(r).includes(deferredQuery));
  }, [inTab, deferredQuery, a, b]);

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
  const lines = (r: EffectiveRow) => Math.max(1, r.aRows.length, r.bRows.length);
  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => lines(visible[i]) * LINE + 34,
    overscan: 8,
  });
  useEffect(() => {
    virtualizer.measure();
    setFocus(0);
    scroller.current?.scrollTo({ top: 0 });
  }, [tab, allColumns, deferredQuery, virtualizer]);
  useEffect(() => {
    if (focus >= visible.length && visible.length > 0) setFocus(visible.length - 1);
  }, [visible.length, focus]);

  const toggle = (r: EffectiveRow) => {
    if (r.bucket === "only_a") {
      const x = r.aRows[0];
      setSelA((s) => {
        const n = new Set(s);
        if (n.has(x)) n.delete(x);
        else n.add(x);
        return n;
      });
    } else if (r.bucket === "only_b") {
      const x = r.bRows[0];
      setSelB((s) => {
        const n = new Set(s);
        if (n.has(x)) n.delete(x);
        else n.add(x);
        return n;
      });
    }
  };
  const decisionOf = (r: EffectiveRow) => (r.ref.kind === "result" ? decisions.get(r.ref.index) : undefined);

  const onKey = (e: React.KeyboardEvent) => {
    if (visible.length === 0 || (e.target as HTMLElement).tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    const r = visible[focus];
    if (k === "j" || e.key === "ArrowDown") setFocus((f) => Math.min(visible.length - 1, f + 1));
    else if (k === "k" || e.key === "ArrowUp") setFocus((f) => Math.max(0, f - 1));
    else if (tab === "review" && r?.ref.kind === "result" && (k === "a" || k === "r" || k === "u")) {
      onDecide(r.ref.index, k === "a" ? "accepted" : k === "r" ? "rejected" : null);
      if (k !== "u") setFocus((f) => Math.min(visible.length - 1, f + 1));
    } else if ((tab === "only_a" || tab === "only_b") && (e.key === " " || k === "x") && r) toggle(r);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    if (visible.length) virtualizer.scrollToIndex(focus, { align: "auto" });
  }, [focus, visible.length, virtualizer]);

  // Totals of the selected rows, so a manual group can be checked before linking.
  const amountPair = config.pairs.find((p) => p.role === "amount");
  const total = (t: Table, col: string | undefined, sel: Set<number>) => {
    const i = col ? t.columns.indexOf(col) : -1;
    if (i < 0) return null;
    let cents = 0;
    for (const r of sel) {
      const v = parseAmount(t.rows[r][i] ?? null);
      if (v !== null) cents += toCents(v);
    }
    return formatAmount(cents);
  };
  const selected = selA.size + selB.size;

  const firstCol = tab === "review" ? 164 : LINKED.includes(tab) ? 132 : 104;
  const gridCols = `${firstCol}px minmax(220px, 1.2fr) repeat(${shown.length}, ${COL_W}px)`;
  const minWidth = firstCol + 240 + shown.length * COL_W;
  const undecided = tab === "review" ? inTab.filter((r) => !decisionOf(r)).length : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" role="tablist" aria-label="Result groups">
        {BUCKET_ORDER.map((k) => {
          const s = BUCKET_STYLE[k];
          const active = tab === k;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="results-panel"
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
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search this list"
            aria-label="Search this list"
            data-testid="search"
            className="w-48 rounded-md border border-line bg-surface px-2 py-1.5 text-sm"
          />
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={allColumns} onChange={(e) => setAllColumns(e.target.checked)} />
            Show all columns
          </label>
        </div>
      </div>

      {deferredQuery ? (
        <p className="text-xs text-muted" data-testid="search-count">
          {visible.length.toLocaleString("en-US")} of {inTab.length.toLocaleString("en-US")} shown
        </p>
      ) : null}

      {tab === "review" && undecided > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-b-review-soft p-3 text-sm" data-testid="bulk-review">
          <span>{undecided.toLocaleString("en-US")} pairs to decide.</span>
          <NumberField label="Accept all at or above (%)" min={0} max={100} value={bulkMin} onChange={(e) => setBulkMin(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
          <Button onClick={() => onDecideAll(bulkMin / 100, false)} data-testid="accept-above">
            Accept all
          </Button>
          <Button onClick={() => onDecideAll(bulkMin / 100, true)} data-testid="accept-reject-rest">
            Accept all, reject the rest
          </Button>
        </div>
      ) : null}

      {selected > 0 ? (
        <div className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-accent bg-accent-soft p-3 text-sm" data-testid="selection-bar">
          <span>
            Selected {selA.size.toLocaleString("en-US")} in {labelA}
            {amountPair && selA.size ? ` (${total(a, amountPair.a, selA)})` : ""} and {selB.size.toLocaleString("en-US")} in {labelB}
            {amountPair && selB.size ? ` (${total(b, amountPair.b, selB)})` : ""}.
          </span>
          {selA.size === 0 || selB.size === 0 ? <span className="text-muted">Pick rows on both sides, using both tabs.</span> : null}
          <div className="ml-auto flex gap-2">
            <Button
              variant="primary"
              disabled={selA.size === 0 || selB.size === 0}
              onClick={() => {
                onLink([...selA], [...selB]);
                setSelA(new Set());
                setSelB(new Set());
              }}
              data-testid="link-selected"
            >
              Match selected
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setSelA(new Set());
                setSelB(new Set());
              }}
            >
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-muted" id="results-panel">
          {deferredQuery ? "No rows match your search." : "Nothing here."}
        </p>
      ) : (
        <div
          ref={scroller}
          id="results-panel"
          tabIndex={0}
          onKeyDown={onKey}
          data-testid="results-grid"
          className="h-[560px] overflow-auto rounded-xl border border-line bg-surface"
          role="table"
          aria-label={bucketLabel(tab, labelA, labelB)}
          aria-rowcount={visible.length + 1}
        >
          <div style={{ minWidth }}>
            <div role="rowgroup" className="sticky top-0 z-10">
              <div role="row" className="grid border-b border-line bg-surface-2 text-xs font-medium text-muted" style={{ gridTemplateColumns: gridCols }}>
                <div role="columnheader" className="px-3 py-2">
                  {tab === "review" ? "Decision" : tab === "only_a" || tab === "only_b" ? "Select" : "Confidence"}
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
            </div>
            <div role="rowgroup" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((v) => {
                const r = visible[v.index];
                const n = lines(r);
                const diffCols = new Set(r.diffs.map((d) => d.column));
                const diffPairs = new Set(config.pairs.map((p, i) => (diffCols.has(diffLabel(p)) ? i : -1)).filter((i) => i >= 0));
                const decision = decisionOf(r);
                const focused = v.index === focus;
                const isSelected = (r.bucket === "only_a" && selA.has(r.aRows[0])) || (r.bucket === "only_b" && selB.has(r.bRows[0]));
                return (
                  <div
                    key={rowKey(r)}
                    role="row"
                    aria-rowindex={v.index + 2}
                    data-testid="result-row"
                    className={`absolute left-0 right-0 grid border-b border-line text-sm ${focused ? "bg-accent-soft" : isSelected ? "bg-surface-2" : ""}`}
                    style={{ transform: `translateY(${v.start}px)`, height: v.size, gridTemplateColumns: gridCols }}
                  >
                    <div role="cell" className="flex flex-col justify-center gap-1 px-3">
                      {tab === "review" && r.ref.kind === "result" ? (
                        <div className="flex gap-1">
                          <Button
                            className={`!px-2 !py-1 text-xs ${decision === "accepted" ? "!bg-b-matched !text-white" : ""}`}
                            onClick={() => onDecide((r.ref as { index: number }).index, decision === "accepted" ? null : "accepted")}
                            aria-pressed={decision === "accepted"}
                          >
                            Accept
                          </Button>
                          <Button
                            className={`!px-2 !py-1 text-xs ${decision === "rejected" ? "!bg-b-only-a !text-white" : ""}`}
                            onClick={() => onDecide((r.ref as { index: number }).index, decision === "rejected" ? null : "rejected")}
                            aria-pressed={decision === "rejected"}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : r.bucket === "only_a" || r.bucket === "only_b" ? (
                        <label className="flex items-center gap-2 text-xs text-muted">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggle(r)}
                            data-testid="select-row"
                            aria-label={`Select row ${(r.bucket === "only_a" ? r.aRows[0] : r.bRows[0]) + 1}`}
                          />
                          Select
                        </label>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="tabular text-muted">{r.ref.kind === "manual" ? "you" : `${Math.round(r.confidence * 100)}%`}</span>
                          <button
                            type="button"
                            className="text-xs text-b-only-a underline underline-offset-2"
                            onClick={() => onUnmatch(r.ref)}
                            data-testid="unmatch"
                            aria-label="Unmatch these rows"
                          >
                            Unmatch
                          </button>
                        </div>
                      )}
                    </div>
                    <div role="cell" className="flex items-center px-3 py-1 text-xs leading-snug text-muted">
                      <span className="line-clamp-3" title={r.reason}>
                        {r.reason}
                      </span>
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
                            const text = row !== undefined ? cellToString(table.rows[row][c.idx] ?? null) : "";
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
      {visible.length > 0 ? (
        <p className="text-xs text-muted">
          Keyboard: click the table, then J/K or arrows to move.{" "}
          {tab === "review" ? "A accepts, R rejects, U undoes." : tab === "only_a" || tab === "only_b" ? "Space selects a row for matching by hand." : null}
        </p>
      ) : null}
    </div>
  );
}
