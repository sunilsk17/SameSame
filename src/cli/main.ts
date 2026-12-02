/**
 * Command-line interface: the same readers and engine as the web app, for scripts and scheduled
 * jobs. Files are read from disk and nothing is sent anywhere.
 *
 *   samesame invoices.xlsx payments.csv --preset payments-invoices --out report.xlsx
 */
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { autoConfig, BUCKETS, ENGINE_VERSION, fingerprint, PRESETS, PRESET_ORDER, runMatch, type MatchConfig, type PresetId, type Table } from "../lib/engine";
import { buildCsv, bucketTitle, exportWorkbook } from "../lib/io/export";
import { defaultSheet, parseFile, type ParsedWorkbook } from "../lib/io/parse";
import { missingColumns, parseRecipeFile } from "../lib/recipes";

export interface CliIo {
  out: (s: string) => void;
  err: (s: string) => void;
}

const USAGE = `Usage: samesame <file-a> <file-b> [options]

Reconcile two spreadsheets (CSV, TSV, .xlsx, .xls, .ods) on this computer.

Options:
  -p, --preset <task>     ${PRESET_ORDER.join(", ")}
                          (default: payments-invoices)
      --sheet-a <name>    sheet to use in file A (default: the largest visible sheet)
      --sheet-b <name>    sheet to use in file B
  -r, --recipe <file>     settings from a recipe file downloaded from the web app
      --recipe-name <n>   which recipe in that file (default: the first that fits the files)
  -o, --out <file>        write the report: .xlsx (one tab per result) or .csv
      --json              print the full result as JSON
      --fail-on-unmatched exit with code 2 when any row is unmatched or needs review
  -q, --quiet             print nothing but errors (and --json output)
  -h, --help              show this help
  -v, --version           show the version

Exit codes: 0 done, 1 error, 2 rows left over (with --fail-on-unmatched).`;

class UsageError extends Error {}

async function load(path: string, sheet: string | undefined): Promise<{ table: Table; book: ParsedWorkbook; sheet: string }> {
  const buf = await readFile(path);
  const book = await parseFile(basename(path), buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const i = sheet === undefined ? defaultSheet(book) : book.sheets.findIndex((s) => s.name === sheet);
  if (i < 0) throw new UsageError(`${basename(path)} has no sheet "${sheet}". Sheets: ${book.sheets.map((s) => s.name).join(", ")}.`);
  return { table: book.sheets[i].table, book, sheet: book.sheets[i].name };
}

export async function main(argv: string[], io: CliIo): Promise<number> {
  let args: ReturnType<typeof parse>;
  function parse() {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        preset: { type: "string", short: "p" },
        "sheet-a": { type: "string" },
        "sheet-b": { type: "string" },
        recipe: { type: "string", short: "r" },
        "recipe-name": { type: "string" },
        out: { type: "string", short: "o" },
        json: { type: "boolean" },
        "fail-on-unmatched": { type: "boolean" },
        quiet: { type: "boolean", short: "q" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  }
  try {
    args = parse();
  } catch (e) {
    io.err(`${e instanceof Error ? e.message : String(e)}\n\n${USAGE}`);
    return 1;
  }
  const o = args.values;
  if (o.help) {
    io.out(USAGE);
    return 0;
  }
  if (o.version) {
    io.out(`samesame ${ENGINE_VERSION}`);
    return 0;
  }
  const say = (s: string) => {
    if (!o.quiet) (o.json ? io.err : io.out)(s);
  };

  try {
    if (args.positionals.length !== 2) throw new UsageError("Give exactly two files.");
    const [pathA, pathB] = args.positionals.map((p) => resolve(p));
    const [fa, fb] = await Promise.all([load(pathA, o["sheet-a"]), load(pathB, o["sheet-b"])]);

    let config: MatchConfig;
    let presetId = (o.preset ?? "payments-invoices") as PresetId;
    if (!PRESETS[presetId]) throw new UsageError(`Unknown preset "${o.preset}". Use one of: ${PRESET_ORDER.join(", ")}.`);
    if (o.recipe) {
      const { recipes } = parseRecipeFile(await readFile(resolve(o.recipe), "utf8"));
      const fits = recipes.filter((r) => missingColumns(r, fa.table.columns, fb.table.columns).length === 0);
      const recipe = o["recipe-name"] ? recipes.find((r) => r.name === o["recipe-name"]) : fits[0];
      if (!recipe) throw new UsageError(o["recipe-name"] ? `No recipe named "${o["recipe-name"]}" in ${o.recipe}.` : `No recipe in ${o.recipe} fits these files.`);
      const missing = missingColumns(recipe, fa.table.columns, fb.table.columns);
      if (missing.length) throw new UsageError(`Recipe "${recipe.name}" needs columns these files do not have: ${missing.join(", ")}.`);
      config = recipe.config;
      presetId = recipe.preset;
    } else {
      config = autoConfig(fa.table, fb.table, presetId);
    }
    if (config.pairs.length === 0) throw new UsageError("No columns could be paired automatically. Make a recipe in the web app and pass it with --recipe.");

    const preset = PRESETS[presetId];
    const result = runMatch(fa.table, fb.table, config);
    const describe = (f: typeof fa) => `${f.book.fileName} (${f.table.rows.length.toLocaleString("en-US")} rows${f.book.sheets.length > 1 ? `, sheet "${f.sheet}"` : ""}; ${f.book.format})`;
    say(`SameSame ${ENGINE_VERSION} · ${preset.title}`);
    say(`${preset.labelA}: ${describe(fa)}`);
    say(`${preset.labelB}: ${describe(fb)}`);
    say(`Compared: ${config.pairs.map((p) => `${p.a} ↔ ${p.b} (${p.role})`).join(", ")}`);
    say("");
    const width = Math.max(...BUCKETS.map((k) => bucketTitle(k, preset.labelA, preset.labelB).length));
    for (const k of BUCKETS) say(`  ${bucketTitle(k, preset.labelA, preset.labelB).padEnd(width)}  ${result.summary[k].toLocaleString("en-US").padStart(8)}`);
    const ignored = result.summary.ignored_a + result.summary.ignored_b;
    if (ignored) say(`  ${"Ignored rows".padEnd(width)}  ${ignored.toLocaleString("en-US").padStart(8)}`);
    for (const n of result.notes) say(`\nNote: ${n}`);
    for (const w of result.warnings) say(`\nWarning: ${w}`);
    say(`\nDone in ${(result.durationMs / 1000).toFixed(2)} s.`);

    if (o.out) {
      const outPath = resolve(o.out);
      const input = { a: fa.table, b: fb.table, labelA: preset.labelA, labelB: preset.labelB, config, result, rows: result.rows };
      const ext = extname(outPath).toLowerCase();
      if (ext === ".csv") await writeFile(outPath, buildCsv(input), "utf8");
      else if (ext === ".xlsx") {
        const blob = await exportWorkbook({ ...input, fingerprint: await fingerprint(fa.table, fb.table, config) });
        await writeFile(outPath, Buffer.from(await blob.arrayBuffer()));
      } else throw new UsageError("--out must end in .xlsx or .csv.");
      say(`Report written to ${outPath}`);
    }
    if (o.json) {
      io.out(
        JSON.stringify(
          {
            engineVersion: result.engineVersion,
            preset: presetId,
            files: { a: fa.book.fileName, b: fb.book.fileName },
            config,
            summary: result.summary,
            notes: result.notes,
            warnings: result.warnings,
            // Row numbers are data rows counted from 0 (the first row under the header).
            rows: result.rows,
          },
          null,
          2,
        ),
      );
    }
    const leftOver = result.summary.review + result.summary.only_a + result.summary.only_b;
    return o["fail-on-unmatched"] && leftOver > 0 ? 2 : 0;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    io.err(e instanceof UsageError ? `${msg}\n\nRun samesame --help for usage.` : `Error: ${msg}`);
    return 1;
  }
}
