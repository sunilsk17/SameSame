import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import readXlsx from "read-excel-file/node";
import { describe, expect, it } from "vitest";
import { autoConfig, runMatch } from "../../lib/engine";
import { defaultSheet, parseFile } from "../../lib/io/parse";
import { main } from "../main";

const SAMPLES = join(import.meta.dirname, "..", "..", "..", "public", "samples");
const sample = (f: string) => join(SAMPLES, f);

async function run(...argv: string[]) {
  const out: string[] = [], err: string[] = [];
  const code = await main(argv, { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

async function table(f: string) {
  const buf = readFileSync(sample(f));
  const book = await parseFile(f, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  return book.sheets[defaultSheet(book)].table;
}

describe("samesame command line", () => {
  it("prints the same summary as the engine", async () => {
    const { code, out } = await run(sample("invoices.xlsx"), sample("payments.csv"));
    expect(code).toBe(0);
    const a = await table("invoices.xlsx"), b = await table("payments.csv");
    const s = runMatch(a, b, autoConfig(a, b, "payments-invoices")).summary;
    expect(out).toMatch(new RegExp(`Grouped\\s+${s.grouped}\\n`));
    expect(out).toMatch(new RegExp(`Only in Invoices\\s+${s.only_a}\\n`));
    expect(out).toContain("Invoices: invoices.xlsx (80 rows; Excel workbook (.xlsx))");
  });

  it("writes Excel and CSV reports", async () => {
    const dir = mkdtempSync(join(tmpdir(), "samesame-cli-"));
    const xlsx = join(dir, "report.xlsx"), csv = join(dir, "report.csv");
    expect((await run(sample("bank-book.csv"), sample("bank-statement.xls"), "-p", "bank-reconciliation", "-o", xlsx)).code).toBe(0);
    const sheets = await readXlsx(readFileSync(xlsx));
    expect(sheets.map((s) => s.sheet)).toEqual(["Summary", "Matched", "Matched with differences", "Grouped", "Needs review", "Only in Books", "Only in Bank statement"]);
    expect(sheets[0].data.map((r) => r.join(" ")).join("\n")).toMatch(/Input fingerprint \(SHA-256\) [0-9a-f]{64}/);
    expect((await run(sample("orders.csv"), sample("settlement.csv"), "-p", "payouts-orders", "-o", csv, "-q")).out).toBe("");
    expect(readFileSync(csv, "utf8")).toMatch(/^﻿Result,Group,Confidence,Why,Differences,Orders: Order ID/);
  });

  it("prints JSON and can fail when rows are left over", async () => {
    const r = await run(sample("crm-contacts.csv"), sample("newsletter-list.csv"), "-p", "missing-rows", "--json", "--fail-on-unmatched");
    expect(r.code).toBe(2);
    const data = JSON.parse(r.out);
    expect(data.preset).toBe("missing-rows");
    expect(data.summary.only_a).toBeGreaterThan(0);
    expect(r.err).toContain("Only in List A"); // the summary moves to stderr with --json
  });

  it("uses a recipe file from the web app", async () => {
    const dir = mkdtempSync(join(tmpdir(), "samesame-cli-"));
    const file = join(dir, "recipes.json");
    const recipe = {
      name: "Staff by ID only",
      preset: "versions",
      labelA: "March",
      labelB: "April",
      config: { preset: "versions", pairs: [{ a: "Employee ID", b: "Employee ID", role: "key", required: true }], groups: null, rules: [] },
    };
    writeFileSync(file, JSON.stringify({ format: "samesame-recipes", version: 1, recipes: [recipe] }));
    const r = await run(sample("staff-march.csv"), sample("staff-april.csv"), "--recipe", file);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Compared: Employee ID ↔ Employee ID (key)");
    expect(r.out).toMatch(/Matched with differences\s+0\n/); // no compare columns in this recipe
    expect((await run(sample("staff-march.csv"), sample("staff-april.csv"), "--recipe", file, "--recipe-name", "Nope")).err).toContain('No recipe named "Nope"');
  });

  it("explains mistakes", async () => {
    expect((await run("only-one.csv")).err).toContain("Give exactly two files.");
    expect((await run(sample("orders.csv"), sample("settlement.csv"), "-p", "nope")).err).toContain('Unknown preset "nope"');
    expect((await run(sample("orders.csv"), sample("missing.csv"))).err).toMatch(/^Error: ENOENT/);
    expect((await run(sample("invoices.xlsx"), sample("payments.csv"), "--sheet-a", "Nope")).err).toContain('has no sheet "Nope"');
    expect((await run(sample("orders.csv"), sample("settlement.csv"), "-o", "report.pdf")).err).toContain("--out must end in .xlsx or .csv");
    expect((await run("--version")).out).toMatch(/^samesame \d+\.\d+\.\d+$/);
    expect((await run("--help")).out).toContain("Usage: samesame <file-a> <file-b> [options]");
  });
});
