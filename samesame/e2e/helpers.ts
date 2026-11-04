import { readFileSync } from "node:fs";
import { join } from "node:path";
import { autoConfig, runMatch, type PresetId } from "../src/lib/engine";
import { defaultSheet, parseFile } from "../src/lib/io/parse";
import { SAMPLES } from "../src/lib/samples";

export const SAMPLE_DIR = join(import.meta.dirname, "..", "public", "samples");

/** What the engine produces for a preset's sample files, computed in Node for comparison. */
export async function expectedSummary(preset: PresetId) {
  const load = async (f: string) => {
    const buf = readFileSync(join(SAMPLE_DIR, f));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const book = await parseFile(f, ab);
    return book.sheets[defaultSheet(book)].table;
  };
  const s = SAMPLES[preset];
  const a = await load(s.a.file);
  const b = await load(s.b.file);
  return runMatch(a, b, autoConfig(a, b, preset)).summary;
}
