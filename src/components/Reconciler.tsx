"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { explainLink } from "@/lib/engine/match";
import { PRESETS, PRESET_ORDER } from "@/lib/engine/presets";
import type { MatchConfig, MatchResult, PresetId, Side } from "@/lib/engine/types";
import { buildCsv, exportWorkbook } from "@/lib/io/export";
import { checkFileSize } from "@/lib/io/limits";
import { deleteRecipe, importRecipes, loadRecipes, missingColumns, recipesToFile, saveRecipe, type Recipe } from "@/lib/recipes";
import { decide, decideAll, effectiveRows, hasEdits, link, NO_EDITS, push, undo, unmatch, type Edits, type History, type RowRef } from "@/lib/review";
import { SAMPLES } from "@/lib/samples";
import { BASE_PATH } from "@/lib/site";
import { CancelledError, EngineClient } from "@/lib/worker/client";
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

type PerSide<T> = Partial<Record<Side, T>>;

/** The run whose result is on screen: the settings it used and the user's changes to it. */
interface Run {
  id: number;
  config: MatchConfig;
  result: MatchResult;
}

const NO_HISTORY: History = { past: [], present: NO_EDITS };

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const today = () => new Date().toISOString().slice(0, 10);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Reconciler({ initialPreset = "payments-invoices", lockPreset = false }: Props) {
  const client = useRef<EngineClient | null>(null);
  const [preset, setPreset] = useState<PresetId>(initialPreset);
  const [files, setFiles] = useState<PerSide<LoadedFile>>({});
  const [busy, setBusy] = useState<PerSide<boolean>>({});
  const [fileError, setFileError] = useState<PerSide<string>>({});
  const [fileWarning, setFileWarning] = useState<PerSide<string>>({});
  const [config, setConfig] = useState<MatchConfig | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [stale, setStale] = useState(false);
  const [history, setHistory] = useState<History>(NO_HISTORY);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ p: number; stage: string }>({ p: 0, stage: "" });
  const [error, setError] = useState<string | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipeName, setRecipeName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const recipeInput = useRef<HTMLInputElement>(null);
  const runCounter = useRef(0);
  /** A recipe chosen while the task is switching; applied once suggestions arrive. */
  const pendingRecipe = useRef<MatchConfig | null>(null);

  const def = PRESETS[preset];
  const labelA = def.labelA;
  const labelB = def.labelB;
  const edits: Edits = history.present;

  const suggest = useCallback(async (p: PresetId) => {
    if (!client.current) return;
    try {
      const c = await client.current.suggest(p);
      setConfig(pendingRecipe.current ?? c);
      pendingRecipe.current = null;
    } catch (e) {
      setError(message(e));
    }
  }, []);

  const loadFile = useCallback(async (side: Side, file: File) => {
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
      const loaded = await client.current.load(side, file);
      if (loaded.table.rows.length === 0) throw new Error("No data rows were found in this file.");
      setFiles((f) => ({ ...f, [side]: loaded }));
    } catch (e) {
      setFileError((f) => ({ ...f, [side]: message(e) }));
    } finally {
      setBusy((b) => ({ ...b, [side]: false }));
    }
  }, []);

  const loadSample = useCallback(
    async (p: PresetId) => {
      const s = SAMPLES[p];
      setNotice(null);
      try {
        const [fa, fb] = await Promise.all(
          [s.a.file, s.b.file].map(async (name) => {
            const res = await fetch(`${BASE_PATH}/samples/${name}`);
            if (!res.ok) throw new Error(`Could not load the sample file ${name}.`);
            return new File([await res.blob()], name);
          }),
        );
        await Promise.all([loadFile("a", fa), loadFile("b", fb)]);
        setNotice(s.story);
      } catch (e) {
        setError(message(e));
      }
    },
    [loadFile],
  );

  // Start the engine, read ?preset= and ?sample=1 once.
  useEffect(() => {
    client.current = new EngineClient();
    setRecipes(loadRecipes());
    const params = new URLSearchParams(window.location.search);
    const p = params.get("preset") as PresetId | null;
    const chosen = p && PRESETS[p] && !lockPreset ? p : initialPreset;
    if (chosen !== initialPreset) setPreset(chosen);
    if (params.get("sample") === "1") void loadSample(chosen);
    return () => client.current?.terminate();
  }, [initialPreset, lockPreset, loadSample]);

  // New files or a new task: suggest column pairs again and drop the old result.
  const fileKey = `${files.a?.fileName}|${files.a?.sheet}|${files.b?.fileName}|${files.b?.sheet}`;
  const bothLoaded = !!(files.a && files.b);
  useEffect(() => {
    setRun(null);
    setStale(false);
    setHistory(NO_HISTORY);
    if (bothLoaded) void suggest(preset);
    else setConfig(null);
  }, [fileKey, bothLoaded, preset, suggest]);

  const rows = useMemo(() => (run ? effectiveRows(run.result, edits) : []), [run, edits]);
  const changed = hasEdits(edits);
  const changeCount = edits.decisions.size + edits.unmatched.size + edits.manual.length;

  const edit = (f: (e: Edits) => Edits) => setHistory((h) => push(h, f(h.present)));

  async function selectSheet(side: Side, sheet: string) {
    if (!client.current) return;
    setBusy((b) => ({ ...b, [side]: true }));
    try {
      const loaded = await client.current.selectSheet(side, sheet);
      setFiles((f) => ({ ...f, [side]: loaded }));
    } catch (e) {
      setFileError((f) => ({ ...f, [side]: message(e) }));
    } finally {
      setBusy((b) => ({ ...b, [side]: false }));
    }
  }

  async function clearFile(side: Side) {
    await client.current?.clear(side);
    setFiles((f) => ({ ...f, [side]: undefined }));
  }

  function changeConfig(c: MatchConfig) {
    setConfig(c);
    if (run) setStale(true);
  }

  async function reconcile() {
    if (!client.current || !config) return;
    if (run && changed && !window.confirm("Run again? Your review decisions and manual matches on the current result will be cleared.")) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    setProgress({ p: 0, stage: "Starting" });
    try {
      const result = await client.current.run(config, (p, stage) => setProgress({ p, stage }));
      setRun({ id: ++runCounter.current, config, result });
      setStale(false);
      setHistory(NO_HISTORY);
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) {
      if (e instanceof CancelledError) setNotice("Reconciliation cancelled. Your files are still loaded.");
      else setError(message(e));
    } finally {
      setRunning(false);
    }
  }

  function cancel() {
    client.current?.cancel();
  }

  async function download(kind: "xlsx" | "csv") {
    if (!run || !files.a || !files.b || !client.current) return;
    setExporting(true);
    try {
      const input = { a: files.a.table, b: files.b.table, labelA, labelB, config: run.config, result: run.result, rows, changes: changeCount };
      const name = `samesame-${run.config.preset}-${today()}`;
      if (kind === "csv") {
        saveBlob(new Blob([buildCsv(input)], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
      } else {
        const fingerprint = await client.current.fingerprint(run.config).catch(() => "");
        saveBlob(await exportWorkbook({ ...input, fingerprint }), `${name}.xlsx`);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setExporting(false);
    }
  }

  function linkRows(aRows: number[], bRows: number[]) {
    if (!run || !files.a || !files.b) return;
    const why = explainLink(files.a.table, files.b.table, run.config, aRows, bRows);
    edit((e) => link(e, { aRows, bRows, ...why }));
  }

  async function startOver() {
    if (changed && !window.confirm("Start over? Your files, result and review decisions will be cleared.")) return;
    await Promise.all([client.current?.clear("a"), client.current?.clear("b")]).catch(() => undefined);
    setFiles({});
    setFileError({});
    setFileWarning({});
    setConfig(null);
    setRun(null);
    setHistory(NO_HISTORY);
    setError(null);
    setNotice(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("sample");
    window.history.replaceState(null, "", url);
  }

  // ---------------------------------------------------------------- recipes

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
      changeConfig(r.config);
    }
    setNotice(`Applied recipe "${r.name}".`);
  }

  async function onImportRecipes(file: File | undefined) {
    if (!file) return;
    try {
      const { added, skipped } = importRecipes(await file.text());
      setRecipes(loadRecipes());
      setError(null);
      setNotice(`Imported ${added} recipe${added === 1 ? "" : "s"}${skipped ? `; ${skipped} could not be read and were skipped` : ""}.`);
    } catch (e) {
      setError(message(e));
    }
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
        {files.a || files.b ? (
          <button type="button" onClick={startOver} className="ml-auto text-fg underline underline-offset-2" data-testid="start-over">
            Start over
          </button>
        ) : null}
      </div>

      {!lockPreset ? (
        <Card>
          <StepTitle n={1} title="What are you doing?" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Task">
            {PRESET_ORDER.map((id) => {
              const p = PRESETS[id];
              const active = id === preset;
              return (
                <button
                  key={id}
                  type="button"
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
            <button type="button" className="text-accent underline underline-offset-2" onClick={() => loadSample(preset)} data-testid="load-sample">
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
        {notice ? (
          <p className="mt-3 text-sm text-muted" data-testid="notice" role="status">
            {notice}
          </p>
        ) : null}
      </Card>

      {ready ? (
        <Card>
          <StepTitle n={lockPreset ? 2 : 3} title="Check how rows are matched" hint="Suggested from your column names and values. Change anything." />
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft p-3 text-sm">
            {fitting.length > 0 ? (
              <>
                <span>Saved recipes that fit these files:</span>
                <Select aria-label="Apply recipe" value="" onChange={(e) => e.target.value && applyRecipe(e.target.value)}>
                  <option value="">Choose…</option>
                  {fitting.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </>
            ) : (
              <span className="text-muted">Have a recipe file from a colleague?</span>
            )}
            <Button className="ml-auto !py-1 text-xs" onClick={() => recipeInput.current?.click()}>
              Import recipes…
            </Button>
            <input
              ref={recipeInput}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              aria-label="Import recipes"
              data-testid="import-recipes"
              onChange={(e) => {
                void onImportRecipes(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          <PairsEditor config={config!} onChange={changeConfig} columnsA={files.a!.profile} columnsB={files.b!.profile} labelA={labelA} labelB={labelB} />
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button variant="primary" className="px-5 py-2.5 text-base" disabled={!canRun} onClick={reconcile} data-testid="run">
              {running ? <Spinner /> : null}
              {running ? "Reconciling…" : run ? "Reconcile again" : "Reconcile"}
            </Button>
            {running ? (
              <>
                <div className="flex min-w-48 flex-1 items-center gap-3 text-sm text-muted" aria-live="polite">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(progress.p * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
                    <div className="h-full bg-accent transition-all" style={{ width: `${Math.round(progress.p * 100)}%` }} />
                  </div>
                  <span className="whitespace-nowrap">{progress.stage}</span>
                </div>
                <Button variant="ghost" onClick={cancel} data-testid="cancel">
                  Cancel
                </Button>
              </>
            ) : stale ? (
              <span className="text-sm text-b-diff" data-testid="stale-note">
                Settings changed since this result. Reconcile again to update it.
              </span>
            ) : null}
          </div>
        </Card>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg bg-b-only-a-soft p-3 text-sm text-b-only-a">
          {error}
        </p>
      ) : null}

      {run && files.a && files.b ? (
        <div ref={resultsRef} className="scroll-mt-20">
          <Card className={stale ? "opacity-90" : ""}>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 className="text-base font-semibold">Results</h2>
              <span className="text-sm text-muted tabular">
                {run.result.summary.rows_a.toLocaleString("en-US")} × {run.result.summary.rows_b.toLocaleString("en-US")} rows in{" "}
                {(run.result.durationMs / 1000).toFixed(run.result.durationMs < 1000 ? 2 : 1)} s
                {changeCount ? ` · ${changeCount} change${changeCount === 1 ? "" : "s"} by you` : ""}
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button onClick={() => setHistory(undo)} disabled={history.past.length === 0} data-testid="undo">
                  Undo
                </Button>
                <Button onClick={() => download("csv")} disabled={exporting} data-testid="export-csv">
                  CSV
                </Button>
                <Button variant="primary" onClick={() => download("xlsx")} disabled={exporting} data-testid="export">
                  {exporting ? <Spinner /> : null} Download Excel report
                </Button>
              </div>
            </div>
            {run.result.notes.map((n) => (
              <p key={n} className="mb-3 rounded-lg bg-b-grouped-soft p-3 text-sm text-b-grouped">
                {n}
              </p>
            ))}
            {run.result.warnings.map((w) => (
              <p key={w} className="mb-3 rounded-lg bg-b-diff-soft p-3 text-sm text-b-diff">
                {w}
              </p>
            ))}
            <Results
              runId={run.id}
              rows={rows}
              config={run.config}
              a={files.a.table}
              b={files.b.table}
              labelA={labelA}
              labelB={labelB}
              decisions={edits.decisions}
              onDecide={(i, d) => edit((e) => decide(e, i, d))}
              onDecideAll={(min, rejectRest) => edit((e) => decideAll(e, run.result, min, rejectRest))}
              onUnmatch={(ref: RowRef) => edit((e) => unmatch(e, ref))}
              onLink={linkRows}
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
                  <Button
                    className="mt-2 !py-1 text-xs"
                    onClick={() => saveBlob(new Blob([recipesToFile(recipes)], { type: "application/json" }), `samesame-recipes-${today()}.json`)}
                    data-testid="export-recipes"
                  >
                    Download recipes as a file
                  </Button>
                </details>
              ) : null}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
