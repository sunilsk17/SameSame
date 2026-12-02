"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PRESETS, PRESET_ORDER } from "@/lib/engine/presets";
import type { MatchConfig, MatchResult, PresetId, Side } from "@/lib/engine/types";
import { exportWorkbook, type Decision } from "@/lib/io/export";
import { checkFileSize } from "@/lib/io/limits";
import { deleteRecipe, loadRecipes, missingColumns, saveRecipe, type Recipe } from "@/lib/recipes";
import { SAMPLES } from "@/lib/samples";
import { BASE_PATH } from "@/lib/site";
import { EngineClient } from "@/lib/worker/client";
import type { LoadedFile } from "@/lib/worker/protocol";
import { FileDrop } from "./FileDrop";
import { PairsEditor } from "./PairsEditor";
import { Results } from "./Results";
import { Button, Card, Select, Spinner, StepTitle } from "./ui";

interface Props {
  initialPreset?: PresetId;
  /** Hide the preset picker (task pages fix the task). */
  lockPreset?: boolean;
}

type Busy = Partial<Record<Side, boolean>>;

export function Reconciler({ initialPreset = "payments-invoices", lockPreset = false }: Props) {
  const client = useRef<EngineClient | null>(null);
  const [preset, setPreset] = useState<PresetId>(initialPreset);
  const [files, setFiles] = useState<Partial<Record<Side, LoadedFile>>>({});
  const [busy, setBusy] = useState<Busy>({});
  const [fileError, setFileError] = useState<Partial<Record<Side, string>>>({});
  const [fileWarning, setFileWarning] = useState<Partial<Record<Side, string>>>({});
  const [config, setConfig] = useState<MatchConfig | null>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ p: number; stage: string }>({ p: 0, stage: "" });
  const [error, setError] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Map<number, Decision>>(new Map());
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipeName, setRecipeName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  /** A recipe chosen while the task is switching; applied once suggestions arrive. */
  const pendingRecipe = useRef<MatchConfig | null>(null);

  const def = PRESETS[preset];
  const labelA = def.labelA;
  const labelB = def.labelB;

  useEffect(() => {
    client.current = new EngineClient();
    setRecipes(loadRecipes());
    const params = new URLSearchParams(window.location.search);
    const p = params.get("preset") as PresetId | null;
    if (p && PRESETS[p] && !lockPreset) setPreset(p);
    if (params.get("sample") === "1") void loadSample((p && PRESETS[p] ? p : initialPreset) as PresetId);
    return () => client.current?.terminate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const suggest = useCallback(async (p: PresetId) => {
    if (!client.current) return;
    try {
      const c = await client.current.suggest(p);
      setConfig(pendingRecipe.current ?? c);
      pendingRecipe.current = null;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Re-suggest column pairs whenever both files are present and the task or a file changes.
  const fileKey = `${files.a?.fileName}|${files.a?.sheet}|${files.b?.fileName}|${files.b?.sheet}`;
  useEffect(() => {
    setResult(null);
    setDecisions(new Map());
    if (files.a && files.b) void suggest(preset);
    else setConfig(null);
  }, [fileKey, preset, suggest]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadFile(side: Side, file: File, sheet?: string) {
    if (!client.current) return;
    const size = checkFileSize(file.size);
    setFileWarning((f) => ({ ...f, [side]: size.warning }));
    if (size.error) {
      setFileError((f) => ({ ...f, [side]: size.error }));
      return;
    }
    setBusy((b) => ({ ...b, [side]: true }));
    setFileError((f) => ({ ...f, [side]: undefined }));
    try {
      const loaded = await client.current.load(side, file, sheet);
      if (loaded.table.rows.length === 0) throw new Error("No data rows were found in this file.");
      setFiles((f) => ({ ...f, [side]: loaded }));
    } catch (e) {
      setFileError((f) => ({ ...f, [side]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy((b) => ({ ...b, [side]: false }));
    }
  }

  async function loadSample(p: PresetId = preset) {
    const s = SAMPLES[p];
    setNotice(null);
    try {
      const [fa, fb] = await Promise.all(
        [s.a.file, s.b.file].map(async (name) => {
          const res = await fetch(`${BASE_PATH}/samples/${name}`);
          if (!res.ok) throw new Error(`Could not load sample ${name}`);
          return new File([await res.blob()], name);
        }),
      );
      await Promise.all([loadFile("a", fa), loadFile("b", fb)]);
      setNotice(s.story);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function selectSheet(side: Side, sheet: string) {
    if (!client.current) return;
    setBusy((b) => ({ ...b, [side]: true }));
    try {
      const loaded = await client.current.selectSheet(side, sheet);
      setFiles((f) => ({ ...f, [side]: loaded }));
    } catch (e) {
      setFileError((f) => ({ ...f, [side]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy((b) => ({ ...b, [side]: false }));
    }
  }

  async function clearFile(side: Side) {
    await client.current?.clear(side);
    setFiles((f) => ({ ...f, [side]: undefined }));
  }

  async function run() {
    if (!client.current || !config) return;
    setRunning(true);
    setError(null);
    setProgress({ p: 0, stage: "Starting" });
    try {
      const r = await client.current.run(config, (p, stage) => setProgress({ p, stage }));
      setResult(r);
      setDecisions(new Map());
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }

  async function download() {
    if (!result || !config || !files.a || !files.b || !client.current) return;
    setExporting(true);
    try {
      const fp = await client.current.fingerprint(config).catch(() => "");
      const blob = await exportWorkbook({ a: files.a.table, b: files.b.table, labelA, labelB, config, result, decisions, fingerprint: fp });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `samesame-${preset}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  function doSaveRecipe() {
    if (!config || !files.a || !files.b) return;
    const name = recipeName.trim() || `${def.title} (${files.a.fileName} ↔ ${files.b.fileName})`;
    saveRecipe({ name, preset, config, labelA, labelB, columnsA: files.a.table.columns, columnsB: files.b.table.columns });
    setRecipes(loadRecipes());
    setRecipeName("");
    setNotice(`Saved recipe "${name}" in this browser. Next time, load your new files and pick it from the list.`);
  }

  function applyRecipe(id: string) {
    const r = recipes.find((x) => x.id === id);
    if (!r || !files.a || !files.b) return;
    const missing = missingColumns(r, files.a.table.columns, files.b.table.columns);
    if (missing.length) {
      setError(`This recipe needs columns these files do not have: ${missing.join(", ")}.`);
      return;
    }
    setError(null);
    if (r.preset !== preset) {
      pendingRecipe.current = r.config;
      setPreset(r.preset);
    } else {
      setConfig(r.config);
      setResult(null);
    }
    setNotice(`Applied recipe "${r.name}".`);
  }

  const ready = !!(files.a && files.b && config);
  const canRun = ready && config!.pairs.length > 0 && !running;
  const fitting = useMemo(
    () => (files.a && files.b ? recipes.filter((r) => missingColumns(r, files.a!.table.columns, files.b!.table.columns).length === 0) : []),
    [recipes, files.a, files.b],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-b-matched/30 bg-b-matched-soft px-3 py-2 text-sm text-b-matched">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
        Your files are processed on this device. Nothing is uploaded.
        <a href={`${BASE_PATH}/privacy/`} className="underline underline-offset-2">
          How to check
        </a>
      </div>

      {!lockPreset ? (
        <Card>
          <StepTitle n={1} title="What are you doing?" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5" role="radiogroup" aria-label="Task">
            {PRESET_ORDER.map((id) => {
              const p = PRESETS[id];
              const active = id === preset;
              return (
                <button
                  key={id}
                  role="radio"
                  aria-checked={active}
                  data-testid={`preset-${id}`}
                  onClick={() => setPreset(id)}
                  className={`rounded-lg border p-3 text-left text-sm transition ${active ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2"}`}
                >
                  <div className="font-medium">{p.title}</div>
                  <div className="mt-1 text-xs text-muted">{p.blurb}</div>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      <Card>
        <StepTitle
          n={lockPreset ? 1 : 2}
          title="Add your two files"
          hint={
            <button type="button" className="text-accent underline underline-offset-2" onClick={() => loadSample()} data-testid="load-sample">
              or try it with sample files
            </button>
          }
        />
        <div className="grid gap-3 md:grid-cols-2">
          {(["a", "b"] as Side[]).map((side) => (
            <FileDrop
              key={side}
              side={side}
              label={side === "a" ? labelA : labelB}
              file={files[side]}
              busy={!!busy[side]}
              error={fileError[side]}
              warning={fileWarning[side]}
              onFile={(f) => loadFile(side, f)}
              onSheet={(s) => selectSheet(side, s)}
              onClear={() => clearFile(side)}
            />
          ))}
        </div>
        {notice ? <p className="mt-3 text-sm text-muted" data-testid="notice">{notice}</p> : null}
      </Card>

      {ready ? (
        <Card>
          <StepTitle n={lockPreset ? 2 : 3} title="Check how rows are matched" hint="Suggested from your column names and values. Change anything." />
          {fitting.length > 0 ? (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft p-3 text-sm">
              <span>Saved recipes that fit these files:</span>
              <Select aria-label="Apply recipe" defaultValue="" onChange={(e) => e.target.value && applyRecipe(e.target.value)}>
                <option value="">Choose…</option>
                {fitting.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <PairsEditor
            config={config!}
            onChange={(c) => {
              setConfig(c);
              setResult(null);
            }}
            columnsA={files.a!.profile}
            columnsB={files.b!.profile}
            labelA={labelA}
            labelB={labelB}
          />
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button variant="primary" className="px-5 py-2.5 text-base" disabled={!canRun} onClick={run} data-testid="run">
              {running ? <Spinner /> : null}
              {running ? "Reconciling…" : "Reconcile"}
            </Button>
            {running ? (
              <div className="flex min-w-48 flex-1 items-center gap-3 text-sm text-muted" aria-live="polite">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full bg-accent transition-all" style={{ width: `${Math.round(progress.p * 100)}%` }} />
                </div>
                <span className="whitespace-nowrap">{progress.stage}</span>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg bg-b-only-a-soft p-3 text-sm text-b-only-a">
          {error}
        </p>
      ) : null}

      {result && config && files.a && files.b ? (
        <div ref={resultsRef} className="scroll-mt-20">
          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold">Results</h2>
              <span className="text-sm text-muted tabular">
                {result.summary.rows_a.toLocaleString("en-US")} × {result.summary.rows_b.toLocaleString("en-US")} rows in{" "}
                {(result.durationMs / 1000).toFixed(result.durationMs < 1000 ? 2 : 1)} s
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="primary" onClick={download} disabled={exporting} data-testid="export">
                  {exporting ? <Spinner /> : null} Download Excel report
                </Button>
              </div>
            </div>
            {result.notes.map((n) => (
              <p key={n} className="mb-3 rounded-lg bg-b-grouped-soft p-3 text-sm text-b-grouped">
                {n}
              </p>
            ))}
            {result.warnings.map((w) => (
              <p key={w} className="mb-3 rounded-lg bg-b-diff-soft p-3 text-sm text-b-diff">
                {w}
              </p>
            ))}
            <Results
              result={result}
              config={config}
              a={files.a.table}
              b={files.b.table}
              labelA={labelA}
              labelB={labelB}
              decisions={decisions}
              onDecide={(i, d) =>
                setDecisions((m) => {
                  const next = new Map(m);
                  if (d) next.set(i, d);
                  else next.delete(i);
                  return next;
                })
              }
            />
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
              <span className="font-medium">Doing this again next month?</span>
              <input
                className="w-64 max-w-full rounded-md border border-line bg-surface px-2 py-1.5"
                placeholder="Recipe name, e.g. Razorpay vs Shopify"
                value={recipeName}
                onChange={(e) => setRecipeName(e.target.value)}
                aria-label="Recipe name"
              />
              <Button onClick={doSaveRecipe} data-testid="save-recipe">
                Save as recipe
              </Button>
              {recipes.length ? (
                <details className="w-full text-xs text-muted">
                  <summary className="cursor-pointer">Saved recipes ({recipes.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {recipes.map((r) => (
                      <li key={r.id} className="flex items-center gap-2">
                        <span className="text-fg">{r.name}</span>
                        <span>· {PRESETS[r.preset].title}</span>
                        <button
                          type="button"
                          className="text-b-only-a underline"
                          onClick={() => {
                            deleteRecipe(r.id);
                            setRecipes(loadRecipes());
                          }}
                        >
                          delete
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
