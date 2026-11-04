/** Sanity check: run every preset on its sample files and print the outcome. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { autoConfig, runMatch, PRESET_ORDER } from "../src/lib/engine/index";
import { defaultSheet, parseFile } from "../src/lib/io/parse";
import { SAMPLES } from "../src/lib/samples";

const dir = join(import.meta.dirname, "..", "public", "samples");
const load = async (f: string) => {
  const buf = readFileSync(join(dir, f));
  const book = await parseFile(f, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  return book.sheets[defaultSheet(book)].table;
};
for (const preset of PRESET_ORDER) {
  const s = SAMPLES[preset];
  const a = await load(s.a.file), b = await load(s.b.file);
  const cfg = autoConfig(a, b, preset);
  const res = runMatch(a, b, cfg);
  console.log(preset.padEnd(18), cfg.pairs.map((p) => `${p.a}~${p.b}:${p.role}`).join(", "));
  console.log(" ".repeat(18), JSON.stringify(res.summary), res.notes.length ? res.notes : "");
}
