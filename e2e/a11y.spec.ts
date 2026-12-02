import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function audit(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")) }));
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    for (const path of ["/", "/privacy/", "/bank-reconciliation-statement/"]) {
      test(`no accessibility violations: ${path}`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        expect(await audit(page)).toEqual([]);
      });
    }

    test("no accessibility violations: the tool with results", async ({ page }) => {
      await page.goto("/app/?preset=payments-invoices&sample=1");
      await page.getByTestId("run").click();
      await expect(page.getByTestId("results-grid")).toBeVisible();
      expect(await audit(page)).toEqual([]);
      await page.getByTestId("tile-review").click();
      await page.getByTestId("tile-only_a").click();
      expect(await audit(page)).toEqual([]);
    });
  });
}
