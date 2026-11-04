/// <reference lib="webworker" />
/**
 * The worker holds both files and runs parsing and matching off the main thread.
 * It never makes network requests.
 */
import { autoConfig, fingerprint, profileTable, runMatch, type Side, type Table, type TableProfile } from "../engine";
import { parseFile, type ParsedWorkbook } from "../io/parse";
import type { LoadedFile, Request, Response } from "./protocol";

const books: Partial<Record<Side, { book: ParsedWorkbook; sheet: number; profile: TableProfile }>> = {};

const post = (r: Response) => (self as unknown as Worker).postMessage(r);

function describe(side: Side): LoadedFile {
  const entry = books[side]!;
  const s = entry.book.sheets[entry.sheet];
  return {
    side,
    fileName: entry.book.fileName,
    format: entry.book.format,
    sheets: entry.book.sheets.map((x) => x.name),
    hiddenSheets: entry.book.sheets.filter((x) => x.hidden).map((x) => x.name),
    sheet: s.name,
    headerRow: s.headerRow,
    table: s.table,
    profile: entry.profile.columns,
  };
}

function tableOf(side: Side): Table {
  const entry = books[side];
  if (!entry) throw new Error(`File ${side.toUpperCase()} is not loaded yet.`);
  return entry.book.sheets[entry.sheet].table;
}

async function handle(req: Request): Promise<unknown> {
  switch (req.type) {
    case "load": {
      const book = await parseFile(req.name, req.data);
      let sheet = 0;
      if (req.sheet) sheet = Math.max(0, book.sheets.findIndex((s) => s.name === req.sheet));
      else {
        // Default to the visible sheet with the most rows.
        const rank = (i: number) => (book.sheets[i].hidden ? -1 : book.sheets[i].table.rows.length);
        book.sheets.forEach((_, i) => {
          if (rank(i) > rank(sheet)) sheet = i;
        });
      }
      books[req.side] = { book, sheet, profile: profileTable(book.sheets[sheet].table) };
      return describe(req.side);
    }
    case "sheet": {
      const entry = books[req.side];
      if (!entry) throw new Error("No file loaded.");
      const idx = entry.book.sheets.findIndex((s) => s.name === req.sheet);
      if (idx < 0) throw new Error(`Sheet ${req.sheet} not found.`);
      entry.sheet = idx;
      entry.profile = profileTable(entry.book.sheets[idx].table);
      return describe(req.side);
    }
    case "clear":
      delete books[req.side];
      return null;
    case "suggest": {
      const a = tableOf("a"), b = tableOf("b");
      return autoConfig(a, b, req.preset, { a: books.a!.profile, b: books.b!.profile });
    }
    case "run": {
      const a = tableOf("a"), b = tableOf("b");
      let last = 0;
      return runMatch(a, b, req.config, (progress, stage) => {
        const now = Date.now();
        if (now - last > 80 || progress >= 1) {
          last = now;
          post({ id: req.id, progress, stage });
        }
      });
    }
    case "fingerprint":
      return fingerprint(tableOf("a"), tableOf("b"), req.config);
  }
}

self.onmessage = async (e: MessageEvent<Request>) => {
  const req = e.data;
  try {
    post({ id: req.id, ok: true, value: await handle(req) });
  } catch (err) {
    post({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
