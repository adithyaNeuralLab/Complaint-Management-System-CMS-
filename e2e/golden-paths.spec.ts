import { expect, test, type Page } from "@playwright/test";
import { resetDatabaseForE2e } from "./helpers/resetDb";

async function signIn(page: Page, email: string, password = "Password@123") {
  await page.getByRole("button", { name: "Sign In" }).click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Campus Email").fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Sign In" }).click();
  await expect(dialog).toBeHidden();
}

async function signOut(page: Page) {
  const signOutBtn = page.getByRole("button", { name: "Sign Out" });
  if (await signOutBtn.isVisible()) {
    await signOutBtn.click();
    await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  }
}

test.describe("Campus CMS Golden Paths", () => {
  test.beforeEach(async ({ page }) => {
    resetDatabaseForE2e();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("table.complaints-table")).toBeVisible();
  });

  test("Golden Path 1: Student files complaint -> Coordinator assigns & resolves -> Student rates", async ({
    page,
  }) => {
    const uniqueDescription = "E2E Golden Path: Projector lamp flickering in Lecture Hall 404";

    // 1. Student signs in & files a new complaint
    await signIn(page, "student@campus.edu");
    await page.getByRole("button", { name: "Submit Complaint" }).click();
    const formDialog = page.locator("dialog[open]");
    await expect(formDialog).toBeVisible();
    const descField = formDialog.getByLabel(/Complaint Description/i);
    await descField.fill(uniqueDescription);
    await descField.blur();
    await expect(formDialog.getByText(/AI NLP Suggestion/i)).toBeVisible();
    await formDialog.getByRole("button", { name: "Submit Complaint" }).click();
    await expect(formDialog).toBeHidden();

    // Locate newly created complaint row and read its ID
    const createdRow = page.locator("table.complaints-table tbody tr", {
      hasText: uniqueDescription,
    });
    await expect(createdRow).toBeVisible();
    const ticketId = (await createdRow.locator("th.cell-id button").innerText()).trim();
    expect(ticketId).toMatch(/^C\d+$/);

    // 2. Coordinator signs in, starts progress (assigns), and resolves ticket
    await signOut(page);
    await signIn(page, "coord@campus.edu");

    const coordRow = page.locator("table.complaints-table tbody tr", { hasText: ticketId });
    await expect(coordRow).toBeVisible();
    await coordRow.getByRole("button", { name: "Start" }).click();
    await expect(coordRow).toContainText("In Progress");

    await coordRow.getByRole("button", { name: "Resolve" }).click();
    const resolveDialog = page.locator("dialog[open]");
    await expect(resolveDialog).toBeVisible();
    await resolveDialog
      .getByLabel(/Resolution Feedback/i)
      .fill("Replaced faulty projector lamp and tested HDMI signal.");
    await resolveDialog.getByRole("button", { name: "Confirm Resolution" }).click();
    await expect(resolveDialog).toBeHidden();
    await expect(coordRow).toContainText("Resolved");

    // 3. Student signs back in, opens ticket details, and submits 5-star satisfaction survey
    await signOut(page);
    await signIn(page, "student@campus.edu");

    const studentRow = page.locator("table.complaints-table tbody tr", { hasText: ticketId });
    await studentRow.getByRole("button", { name: ticketId, exact: true }).click();
    const detailDialog = page.locator("dialog[open]");
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("button", { name: "Overall 5 stars" }).click();
    await detailDialog
      .getByPlaceholder("Optional feedback on the resolution...")
      .fill("Resolved promptly before morning lecture!");
    await detailDialog.getByRole("button", { name: "Submit Survey" }).click();

    await expect(detailDialog).toContainText("Satisfaction Survey");
    await detailDialog.getByRole("button", { name: /Close/i }).first().click();
    await expect(studentRow).toContainText("5/5");
  });

  test("Golden Path 2: Emergency SOS dispatch flow", async ({ page }) => {
    await signIn(page, "student@campus.edu");

    await page.getByRole("button", { name: "SOS Alert" }).click();
    const sosDialog = page.locator("dialog[open]");
    await expect(sosDialog).toBeVisible();
    await sosDialog.getByPlaceholder(/Hostel Block B Gate/i).fill("Science Block Courtyard");
    await sosDialog
      .getByPlaceholder(/Briefly describe/i)
      .fill("Urgent medical assistance needed near Science Block steps");
    await sosDialog.getByRole("button", { name: "Send Immediate SOS Alert" }).click();
    await expect(sosDialog).toBeHidden();

    const sosRow = page.locator("table.complaints-table tbody tr", {
      hasText: "Science Block Courtyard",
    });
    await expect(sosRow).toBeVisible();
    await expect(sosRow).toContainText("Escalated");
  });

  test("Golden Path 3: Parent Consent Portal issuance and verified lookup", async ({ page }) => {
    await signIn(page, "student@campus.edu");

    // Open student's seeded complaint C001 and issue Parent Consent Code
    const row = page.locator("table.complaints-table tbody tr", { hasText: "C001" });
    await row.getByRole("button", { name: "C001", exact: true }).click();
    const detailDialog = page.locator("dialog[open]");
    await expect(detailDialog).toBeVisible();

    const consentBtn = detailDialog.getByRole("button", {
      name: /Issue Parent Consent Code|Guardian Code:/i,
    });
    const initialText = await consentBtn.innerText();
    if (initialText.includes("Issue Parent Consent Code")) {
      await consentBtn.click();
    }
    await expect(consentBtn).toContainText(/Guardian Code: PAR-[A-F0-9]+/i);
    const updatedText = await consentBtn.innerText();
    const codeMatch = updatedText.match(/(PAR-[A-F0-9]+)/i);
    expect(codeMatch).not.toBeNull();
    const accessCode = codeMatch![1];

    await detailDialog.getByRole("button", { name: /Close/i }).first().click();

    // Navigate to Governance & Ops -> Parent Consent Portal and verify lookup
    await page.getByRole("tab", { name: "Governance & Ops" }).click();
    await page.getByRole("tab", { name: "Parent Consent Portal" }).click();
    await page.getByPlaceholder("Ticket ID (e.g. C001)").fill("C001");
    await page.getByPlaceholder("Parent Consent Code (e.g. PAR-4A12)").fill(accessCode);
    await page.getByRole("button", { name: "Verify & View Status" }).click();

    await expect(page.getByText(/C001 · Hostel/i)).toBeVisible();
  });

  test("Golden Path 4: Offline draft queue & online sync", async ({ page }) => {
    const draftText = "Offline draft E2E: Hostel drinking water cooler needs filter cleaning";

    await page.getByRole("button", { name: "Submit Complaint" }).click();
    const formDialog = page.locator("dialog[open]");
    await expect(formDialog).toBeVisible();

    await formDialog.getByLabel(/Reporter Name/i).fill("Offline E2E Student");
    const draftDesc = formDialog.getByLabel(/Complaint Description/i);
    await draftDesc.fill(draftText);
    await draftDesc.blur();
    await expect(formDialog.getByText(/AI NLP Suggestion/i)).toBeVisible();
    await formDialog.getByRole("button", { name: "Save Offline Draft" }).click();
    await expect(formDialog).toBeHidden();

    // Header should show Sync Offline (1)
    const syncBtn = page.getByRole("button", { name: "Sync Offline (1)" });
    await expect(syncBtn).toBeVisible();

    // Sync draft to live backend
    await syncBtn.click();
    await expect(syncBtn).toBeHidden();
    await expect(page.locator("table.complaints-table tbody tr", { hasText: draftText })).toBeVisible();
  });

  test("Golden Path 5: Multilingual switching (EN / KN / HI / TA)", async ({ page }) => {
    const langSelect = page.getByLabel("Interface language");
    const title = page.locator("h1.app-title");

    await expect(title).toHaveText("Smart Complaint Management");

    await langSelect.selectOption("kn");
    await expect(title).toHaveText("ಸ್ಮಾರ್ಟ್ ದೂರು ನಿರ್ವಹಣಾ ವ್ಯವಸ್ಥೆ");

    await langSelect.selectOption("hi");
    await expect(title).toHaveText("स्मार्ट शिकायत प्रबंधन प्रणाली");

    await langSelect.selectOption("ta");
    await expect(title).toHaveText("ஸ்மார்ட் புகார் மேலாண்மை");

    await langSelect.selectOption("en");
    await expect(title).toHaveText("Smart Complaint Management");
  });

  test("Golden Path 6: Accessibility toolbar toggles (font scaling & high contrast)", async ({
    page,
  }) => {
    const a11yRegion = page.getByRole("region", { name: "Accessibility controls" });
    await expect(a11yRegion).toBeVisible();

    // Increase font size (100% -> 108%)
    await a11yRegion.getByRole("button", { name: "Increase font size" }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.fontSize))
      .toBe("108%");

    // Reset font size (100%)
    await a11yRegion.getByRole("button", { name: "Reset font size" }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.fontSize))
      .toBe("100%");

    // Toggle High Contrast mode
    const contrastBtn = a11yRegion.getByRole("button", { name: "Contrast" });
    await contrastBtn.click();
    await expect(contrastBtn).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains("a11y-high-contrast")))
      .toBe(true);

    await contrastBtn.click();
    await expect(contrastBtn).toHaveAttribute("aria-pressed", "false");
  });
});
