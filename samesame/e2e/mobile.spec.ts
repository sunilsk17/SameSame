import { expect, test } from "@playwright/test";

for (const path of ["/", "/app/?preset=payments-invoices&sample=1", "/match-payments-to-invoices/"]) {
  test(`no horizontal page scroll on phones: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const [scrollWidth, width] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(scrollWidth).toBeLessThanOrEqual(width);
  });
}

test("the full flow works on a phone", async ({ page }) => {
  await page.goto("/app/?preset=payouts-orders&sample=1");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("results-grid")).toBeVisible();
  await expect(page.getByTestId("count-matched")).not.toHaveText("0");
});
