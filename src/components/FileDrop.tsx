"use client";
import { useRef, useState } from "react";
import type { LoadedFile } from "@/lib/worker/protocol";
import { Button, Select, Spinner } from "./ui";

interface Props {
  side: "a" | "b";
  label: string;
  file?: LoadedFile;
  busy: boolean;
  error?: string;
  warning?: string;
  onFile: (f: File) => void;
  onSheet: (sheet: string) => void;
  onClear: () => void;
}

const ACCEPT =
  ".csv,.tsv,.txt,.xlsx,.xlsm,.xls,.ods,.htm,.html,.xml,text/csv,text/tab-separated-values,application/vnd.ms-excel," +
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet";

export function FileDrop({ side, label, file, busy, error, warning, onFile, onSheet, onClear }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const pick = (files: FileList | null) => {
    const f = files?.[0];
    if (f) onFile(f);
  };

  return (
    <div
      data-testid={`drop-${side}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files);
      }}
      className={`relative flex min-h-36 flex-col rounded-xl border-2 border-dashed p-4 transition ${
        over ? "border-accent bg-accent-soft" : file ? "border-line bg-surface" : "border-line bg-surface-2/50"
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">{side.toUpperCase()}</span>
        <span className="font-medium">{label}</span>
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        data-testid={`input-${side}`}
        aria-label={`Choose file ${side.toUpperCase()} (${label})`}
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = "";
        }}
      />
      {busy ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted">
          <Spinner /> Reading file…
        </div>
      ) : file ? (
        <div className="mt-3 flex flex-1 flex-col gap-2 text-sm">
          <div className="truncate font-medium" title={file.fileName}>
            {file.fileName}
          </div>
          <div className="text-muted tabular">
            {file.table.rows.length.toLocaleString("en-US")} rows · {file.table.columns.length} columns
            {file.headerRow > 0 ? ` · header found on line ${file.headerRow + 1}` : ""}
          </div>
          <div className="text-xs text-muted" data-testid={`format-${side}`}>
            Read as {file.format}
          </div>
          {file.sheets.length > 1 ? (
            <label className="flex items-center gap-2 text-xs text-muted">
              Sheet
              <Select value={file.sheet} onChange={(e) => onSheet(e.target.value)} aria-label="Sheet">
                {file.sheets.map((s) => (
                  <option key={s} value={s}>
                    {file.hiddenSheets.includes(s) ? `${s} (hidden)` : s}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <div className="mt-auto flex gap-2">
            <Button onClick={() => input.current?.click()}>Replace</Button>
            <Button variant="ghost" onClick={onClear}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="mt-2 flex flex-1 flex-col items-center justify-center gap-1 rounded-lg text-center text-sm text-muted hover:text-fg"
        >
          <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden="true">
            <path d="M12 16V4m0 0l-4 4m4-4l4 4M5 14v4a2 2 0 002 2h10a2 2 0 002-2v-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>
            <span className="font-medium text-accent">Choose a file</span> or drop it here
          </span>
          <span className="text-xs">CSV, TSV, Excel (.xlsx or .xls) or .ods</span>
        </button>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-b-only-a">
          {error}
        </p>
      ) : warning ? (
        <p className="mt-2 text-sm text-b-diff">{warning}</p>
      ) : null}
    </div>
  );
}
