import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { resetDatabaseForE2e } from "./helpers/resetDb";

async function expectNoCriticalOrSeriousViolations(
  page: import("@playwright/test").Page,
  contextLabel: string
) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  const blocking = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious"
  );

  expect(
    blocking,
    `Accessibility violations (${contextLabel}):\n${JSON.stringify(
      blocking.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.map((n) => n.target),
      })),
      null,
      2
    )}`
  ).toEqual([]);
}

test.describe("Automated Accessibility Audit (axe-core WCAG 2.1 A/AA)", () => {
  test.beforeEach(async ({ page }) => {
    resetDatabaseForE2e();
    await page.goto("/");
    await expect(page.locator("table.complaints-table")).toBeVisible();
  });

  test("Main dashboard has no critical or serious WCAG violations", async ({ page }) => {
    await expectNoCriticalOrSeriousViolations(page, "Dashboard Records View");
  });

  test("Submit Complaint modal dialog has no critical or serious WCAG violations", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Submit Complaint" }).click();
    await expect(page.locator("dialog[open]")).toBeVisible();
    await expectNoCriticalOrSeriousViolations(page, "Submit Complaint Dialog");
  });

  test("Governance Hub & High-Contrast mode pass axe-core checks", async ({ page }) => {
    await page.getByRole("tab", { name: "Governance & Ops" }).click();
    await expect(page.getByRole("region", { name: "Campus Governance and Operations Hub" })).toBeVisible();
    await expectNoCriticalOrSeriousViolations(page, "Governance Hub");

    await page.getByRole("button", { name: "Contrast" }).click();
    await expect(page.locator("html")).toHaveClass(/a11y-high-contrast/);
    await expectNoCriticalOrSeriousViolations(page, "Governance Hub (High Contrast)");
  });
});
