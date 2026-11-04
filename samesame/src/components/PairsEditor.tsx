"use client";
import type { ColumnPair, ColumnProfile, ColumnRole, MatchConfig, Rule, Side } from "@/lib/engine/types";
import { Button, NumberField, Select } from "./ui";

interface Props {
  config: MatchConfig;
  onChange: (c: MatchConfig) => void;
  columnsA: ColumnProfile[];
  columnsB: ColumnProfile[];
  labelA: string;
  labelB: string;
}

const ROLE_LABEL: Record<ColumnRole, string> = {
  key: "ID / reference",
  amount: "Amount",
  date: "Date",
  text: "Name / text",
  compare: "Compare only",
};

const KIND_HINT: Record<string, string> = { key: "ID", amount: "amount", date: "date", text: "text", empty: "empty" };

function columnOption(c: ColumnProfile) {
  const sample = c.samples[0] ? ` · e.g. ${c.samples[0].slice(0, 24)}` : "";
  return `${c.name} (${KIND_HINT[c.kind]}${sample})`;
}

export function PairsEditor({ config, onChange, columnsA, columnsB, labelA, labelB }: Props) {
  const setPair = (i: number, patch: Partial<ColumnPair>) => {
    const pairs = config.pairs.map((p, j) => (j === i ? { ...p, ...patch } : p));
    onChange({ ...config, pairs });
  };
  const setTol = (i: number, key: "abs" | "pct" | "days" | "similarity", value: string) => {
    const p = config.pairs[i];
    const n = value === "" ? undefined : Number(value);
    setPair(i, { tolerance: { ...(p.tolerance ?? {}), [key]: n } });
  };
  const removePair = (i: number) => onChange({ ...config, pairs: config.pairs.filter((_, j) => j !== i) });
  const addPair = () => {
    const usedA = new Set(config.pairs.map((p) => p.a));
    const usedB = new Set(config.pairs.map((p) => p.b));
    const a = columnsA.find((c) => !usedA.has(c.name) && c.kind !== "empty") ?? columnsA[0];
    const b = columnsB.find((c) => !usedB.has(c.name) && c.kind !== "empty") ?? columnsB[0];
    if (!a || !b) return;
    onChange({ ...config, pairs: [...config.pairs, { a: a.name, b: b.name, role: "compare" }] });
  };
  const hasAmount = config.pairs.some((p) => p.role === "amount");

  const setRule = (i: number, r: Rule) => onChange({ ...config, rules: config.rules.map((x, j) => (j === i ? r : x)) });
  const addRule = (kind: Rule["kind"]) => {
    const col = columnsA[0]?.name ?? "";
    const r: Rule =
      kind === "stripPrefix"
        ? { kind, side: "a", column: col, prefix: "" }
        : kind === "ignoreIfContains"
          ? { kind, side: "a", column: col, value: "" }
          : { kind, side: "a", column: col };
    onChange({ ...config, rules: [...config.rules, r] });
  };
  const RULE_LABEL: Record<Rule["kind"], [string, string]> = {
    stripPrefix: ["Remove prefix", "prefix"],
    ignoreIfContains: ["Ignore rows where", "contains"],
    ignoreIfEmpty: ["Ignore rows where", "is empty"],
  };
  const colsFor = (side: Side) => (side === "a" ? columnsA : columnsB);

  return (
    <div className="space-y-4">
      {config.pairs.length === 0 ? (
        <p className="rounded-lg bg-b-diff-soft p-3 text-sm text-b-diff">
          No column pairs were found automatically. Add at least one pair so rows can be matched.
        </p>
      ) : null}
      <ul className="space-y-3" aria-label="Column pairs">
        {config.pairs.map((p, i) => (
          <li key={i} data-testid="pair-row" className="rounded-lg border border-line bg-surface-2/40 p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
              <Select aria-label={`${labelA} column`} value={p.a} onChange={(e) => setPair(i, { a: e.target.value })}>
                {columnsA.map((c) => (
                  <option key={c.name} value={c.name}>
                    {columnOption(c)}
                  </option>
                ))}
              </Select>
              <span className="text-center text-muted" aria-hidden="true">
                ↔
              </span>
              <Select aria-label={`${labelB} column`} value={p.b} onChange={(e) => setPair(i, { b: e.target.value })}>
                {columnsB.map((c) => (
                  <option key={c.name} value={c.name}>
                    {columnOption(c)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-1.5 text-xs text-muted">
                Use as
                <Select aria-label="Role" value={p.role} onChange={(e) => setPair(i, { role: e.target.value as ColumnRole, tolerance: undefined })}>
                  {(Object.keys(ROLE_LABEL) as ColumnRole[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </Select>
              </label>
              {p.role === "amount" ? (
                <>
                  <NumberField label="± amount" min={0} step="0.01" value={p.tolerance?.abs ?? ""} onChange={(e) => setTol(i, "abs", e.target.value)} />
                  <NumberField label="± %" min={0} max={50} step="0.1" value={p.tolerance?.pct ?? ""} onChange={(e) => setTol(i, "pct", e.target.value)} />
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input type="checkbox" checked={!!p.required} onChange={(e) => setPair(i, { required: e.target.checked })} />
                    must agree
                  </label>
                  <label
                    className="flex items-center gap-1.5 text-xs text-muted"
                    title="Money in pairs only with money in. Works even when one file records money in as negative (books vs bank)."
                  >
                    <input type="checkbox" checked={!!p.matchSign} onChange={(e) => setPair(i, { matchSign: e.target.checked })} />
                    same direction
                  </label>
                </>
              ) : null}
              {p.role === "date" ? (
                <>
                  <NumberField label="± days" min={0} max={365} value={p.tolerance?.days ?? ""} onChange={(e) => setTol(i, "days", e.target.value)} />
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    Read 03/04 as
                    <Select aria-label="Date order" value={p.dateOrder ?? "auto"} onChange={(e) => setPair(i, { dateOrder: e.target.value as ColumnPair["dateOrder"] })}>
                      <option value="auto">auto-detect</option>
                      <option value="dmy">3 April (day first)</option>
                      <option value="mdy">March 4 (month first)</option>
                    </Select>
                  </label>
                </>
              ) : null}
              {p.role === "text" ? (
                <NumberField
                  label="similarity ≥"
                  min={0.5}
                  max={1}
                  step="0.01"
                  value={p.tolerance?.similarity ?? 0.85}
                  onChange={(e) => setTol(i, "similarity", e.target.value)}
                />
              ) : null}
              {p.role === "key" ? (
                <label className="flex items-center gap-1.5 text-xs text-muted" title="Use when the column only sometimes holds the ID, like a payment reference">
                  <input type="checkbox" checked={!!p.bonusOnly} onChange={(e) => setPair(i, { bonusOnly: e.target.checked })} />
                  only count when equal
                </label>
              ) : null}
              <Button variant="danger" className="ml-auto !px-2 !py-1 text-xs" onClick={() => removePair(i)} aria-label={`Remove pair ${p.a} and ${p.b}`}>
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button onClick={addPair}>+ Add a column pair</Button>

      <div className="rounded-lg border border-line p-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            disabled={!hasAmount}
            checked={!!config.groups && hasAmount}
            onChange={(e) => onChange({ ...config, groups: e.target.checked ? { side: "both", maxSize: 5 } : null })}
          />
          Find rows that add up (one payment for several invoices, or instalments)
        </label>
        {config.groups && hasAmount ? (
          <div className="mt-2 flex flex-wrap items-center gap-4 pl-6">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Combine rows from
              <Select
                aria-label="Group side"
                value={config.groups.side}
                onChange={(e) => onChange({ ...config, groups: { ...config.groups!, side: e.target.value as "a" | "b" | "both" } })}
              >
                <option value="both">either file</option>
                <option value="a">{labelA}</option>
                <option value="b">{labelB}</option>
              </Select>
            </label>
            <NumberField
              label="up to rows"
              min={2}
              max={8}
              value={config.groups.maxSize}
              onChange={(e) => onChange({ ...config, groups: { ...config.groups!, maxSize: Math.max(2, Math.min(8, Number(e.target.value) || 2)) } })}
            />
            <label className="flex items-center gap-1.5 text-xs text-muted" title="For bank deposits that combine several customers' cheques on one slip.">
              <input
                type="checkbox"
                checked={!!config.groups.anyParty}
                onChange={(e) => onChange({ ...config, groups: { ...config.groups!, anyParty: e.target.checked } })}
              />
              rows may be from different parties (batch deposits)
            </label>
          </div>
        ) : !hasAmount ? (
          <p className="mt-1 pl-6 text-xs text-muted">Needs an amount pair.</p>
        ) : null}
      </div>

      <div className="rounded-lg border border-line p-3">
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <input
            type="checkbox"
            data-testid="consolidate"
            checked={!!config.consolidate}
            onChange={(e) => {
              const key = config.pairs.find((p) => p.role === "key");
              onChange({
                ...config,
                consolidate: e.target.checked ? { side: "b", column: key?.b ?? columnsB[0]?.name ?? "" } : null,
              });
            }}
          />
          Add up rows that share an ID before matching (settlement reports with several lines per order)
        </label>
        {config.consolidate ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 pl-6 text-xs text-muted">
            <span>Combine rows in</span>
            <Select
              aria-label="Combine side"
              value={config.consolidate.side}
              onChange={(e) => {
                const side = e.target.value as Side;
                onChange({ ...config, consolidate: { side, column: colsFor(side)[0]?.name ?? "" } });
              }}
            >
              <option value="a">{labelA}</option>
              <option value="b">{labelB}</option>
            </Select>
            <span>with the same</span>
            <Select
              aria-label="Combine column"
              value={config.consolidate.column}
              onChange={(e) => onChange({ ...config, consolidate: { ...config.consolidate!, column: e.target.value } })}
            >
              {colsFor(config.consolidate.side).map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </Select>
            <span>(amounts are added up)</span>
          </div>
        ) : null}
      </div>

      <details className="rounded-lg border border-line p-3 text-sm">
        <summary className="cursor-pointer font-medium">Advanced: thresholds and clean-up rules</summary>
        <div className="mt-3 flex flex-wrap gap-4">
          <NumberField
            label="Match when score ≥"
            min={0.5}
            max={1}
            step="0.01"
            value={config.matchThreshold ?? 0.82}
            onChange={(e) => onChange({ ...config, matchThreshold: Number(e.target.value) })}
          />
          <NumberField
            label="Review when score ≥"
            min={0.3}
            max={1}
            step="0.01"
            value={config.reviewThreshold ?? 0.6}
            onChange={(e) => onChange({ ...config, reviewThreshold: Number(e.target.value) })}
          />
        </div>
        <ul className="mt-3 space-y-2">
          {config.rules.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">{RULE_LABEL[r.kind][0]}</span>
              <Select aria-label="Side" value={r.side} onChange={(e) => setRule(i, { ...r, side: e.target.value as Side, column: colsFor(e.target.value as Side)[0]?.name ?? "" })}>
                <option value="a">{labelA}</option>
                <option value="b">{labelB}</option>
              </Select>
              <Select aria-label="Column" value={r.column} onChange={(e) => setRule(i, { ...r, column: e.target.value })}>
                {colsFor(r.side).map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
              </Select>
              <span className="text-xs text-muted">{RULE_LABEL[r.kind][1]}</span>
              {r.kind !== "ignoreIfEmpty" ? (
                <input
                  aria-label="Text"
                  className="w-36 rounded-md border border-line bg-surface px-2 py-1 text-sm"
                  value={r.kind === "stripPrefix" ? r.prefix : r.value}
                  onChange={(e) => setRule(i, r.kind === "stripPrefix" ? { ...r, prefix: e.target.value } : { ...r, value: e.target.value })}
                />
              ) : null}
              <Button variant="danger" className="!px-2 !py-1 text-xs" onClick={() => onChange({ ...config, rules: config.rules.filter((_, j) => j !== i) })}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button onClick={() => addRule("stripPrefix")}>+ Remove a prefix</Button>
          <Button onClick={() => addRule("ignoreIfContains")}>+ Ignore rows containing…</Button>
          <Button onClick={() => addRule("ignoreIfEmpty")}>+ Ignore rows with an empty cell</Button>
        </div>
      </details>
    </div>
  );
}
