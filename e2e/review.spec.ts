import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { invoicesAndBankStatement, tableToCsv } from "../src/lib/fixtures/generate";

const BUCKETS = ["matched", "matched_diff", "grouped", "review", "only_a", "only_b"] as const;

async function counts(page: Page) {
  const out: Record<string, number> = {};
  for (const k of BUCKETS) out[k] = Number((await page.getByTestId(`count-${k}`).textContent())!.replace(/,/g, ""));
  return out;
}
const linked = (c: Record<string, number>) => c.matched + c.matched_diff + c.grouped;

test("match leftovers by hand, unmatch, undo, and export what you see", async ({ page }) => {
  await page.goto("/app/?preset=payments-invoices&sample=1");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("tile-matched")).toBeVisible();
  const before = await counts(page);
  expect(before.only_a).toBeGreaterThan(0);
  expect(before.only_b).toBeGreaterThan(0);

  await page.getByTestId("tile-only_a").click();
  await page.getByTestId("select-row").first().check();
  await page.getByTestId("tile-only_b").click();
  await page.getByTestId("select-row").first().check();
  await expect(page.getByTestId("selection-bar")).toContainText("Selected 1 in Invoices");
  await page.getByTestId("link-selected").click();

  await expect(page.getByTestId("count-only_a")).toHaveText(String(before.only_a - 1));
  const after = await counts(page);
  expect(after.only_b).toBe(before.only_b - 1);
  expect(linked(after)).toBe(linked(before) + 1);

  // The manual link is explained and can be found by searching.
  await page.getByTestId(after.matched > before.matched ? "tile-matched" : "tile-matched_diff").click();
  await page.getByTestId("search").fill("matched by you");
  await expect(page.getByTestId("search-count")).toContainText("1 of");
  await expect(page.getByTestId("result-row")).toHaveCount(1);

  // The CSV reflects it.
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-csv").click()]);
  expect(csv.suggestedFilename()).toMatch(/^samesame-payments-invoices-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = readFileSync((await csv.path())!, "utf8");
  expect(text.startsWith("﻿Result,Group,Confidence,Why,Differences,Invoices: ")).toBe(true);
  expect(text).toContain("Matched by you");

  // Unmatch it, then undo the unmatch.
  await page.getByTestId("unmatch").click();
  await expect.poll(() => counts(page)).toEqual(before);
  await page.getByTestId("undo").click();
  await expect.poll(() => counts(page)).toEqual(after);
});

test("unmatch an automatic pair", async ({ page }) => {
  await page.goto("/app/?preset=missing-rows&sample=1");
  await page.getByTestId("run").click();
  await page.getByTestId("tile-matched").click();
  const before = await counts(page);
  await page.getByTestId("unmatch").first().click();
  await expect(page.getByTestId("count-matched")).toHaveText(String(before.matched - 1));
  const after = await counts(page);
  expect(after.only_a).toBe(before.only_a + 1);
  expect(after.only_b).toBe(before.only_b + 1);
  await page.getByTestId("tile-only_a").click();
  await page.getByTestId("search").fill("unmatched by you");
  await expect(page.getByTestId("result-row")).toHaveCount(1);
});

test("decide every review pair at once", async ({ page }) => {
  await page.goto("/app/?preset=names&sample=1");
  await page.getByTestId("run").click();
  await page.getByTestId("tile-review").click();
  const before = await counts(page);
  test.skip(before.review === 0, "sample has nothing to review");
  await page.getByLabel("Accept all at or above (%)").fill("99");
  await page.getByTestId("accept-reject-rest").click();
  await expect(page.getByTestId("count-review")).toHaveText("0");
  const after = await counts(page);
  expect(after.only_a).toBe(before.only_a + before.review);
});

test("search narrows the list", async ({ page }) => {
  await page.goto("/app/?preset=versions&sample=1");
  await page.getByTestId("run").click();
  await page.getByTestId("tile-matched").click();
  const total = await page.getByTestId("count-matched").textContent();
  await page.getByTestId("search").fill("EMP01000");
  await expect(page.getByTestId("search-count")).toHaveText(`1 of ${total} shown`);
  await page.getByTestId("search").fill("no such text anywhere");
  await expect(page.getByText("No rows match your search.")).toBeVisible();
});

test("recipes travel as a file", async ({ page }) => {
  await page.goto("/app/?preset=payouts-orders&sample=1");
  await page.getByTestId("run").click();
  await page.getByLabel("Recipe name").fill("Gateway vs shop");
  await page.getByTestId("save-recipe").click();
  await page.getByText("Saved recipes (1)").click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-recipes").click()]);
  const json = readFileSync((await file.path())!, "utf8");
  expect(JSON.parse(json)).toMatchObject({ format: "samesame-recipes", recipes: [{ name: "Gateway vs shop" }] });

  // A colleague's browser: no recipes until the file is imported.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/app/?preset=payouts-orders&sample=1");
  await expect(page.getByLabel("Apply recipe")).toHaveCount(0);
  await page.getByTestId("import-recipes").setInputFiles({ name: "recipes.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(page.getByTestId("notice")).toHaveText("Imported 1 recipe.");
  await expect(page.getByLabel("Apply recipe")).toContainText("Gateway vs shop");
});

test("changing settings keeps the result but marks it out of date; start over clears everything", async ({ page }) => {
  await page.goto("/app/?preset=payments-invoices&sample=1");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("results-grid")).toBeVisible();
  await page.getByText("Advanced: thresholds and clean-up rules").click();
  await page.getByLabel("Match when score ≥").fill("0.9");
  await expect(page.getByTestId("stale-note")).toBeVisible();
  await expect(page.getByTestId("results-grid")).toBeVisible();

  await page.getByTestId("tile-only_a").click();
  await page.getByTestId("select-row").first().check();
  await page.getByTestId("tile-only_b").click();
  await page.getByTestId("select-row").first().check();
  await page.getByTestId("link-selected").click();
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("start-over").click();
  await expect(page.getByTestId("results-grid")).toHaveCount(0);
  await expect(page.getByTestId("drop-a")).toContainText("Choose a file");
  await expect(page.getByTestId("drop-b")).toContainText("Choose a file");
});

test("a long run can be cancelled and the files stay loaded", async ({ page }) => {
  test.setTimeout(120_000);
  const fx = invoicesAndBankStatement(20000, 9);
  await page.goto("/app/?preset=payments-invoices");
  await page.getByTestId("input-a").setInputFiles({ name: "invoices.csv", mimeType: "text/csv", buffer: Buffer.from(tableToCsv(fx.a)) });
  await page.getByTestId("input-b").setInputFiles({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(tableToCsv(fx.b)) });
  await page.getByTestId("run").click();
  await page.getByTestId("cancel").click();
  await expect(page.getByTestId("notice")).toHaveText("Reconciliation cancelled. Your files are still loaded.");
  await expect(page.getByTestId("run")).toBeEnabled();
  await expect(page.getByTestId("drop-a")).toContainText("20,000 rows");
});
