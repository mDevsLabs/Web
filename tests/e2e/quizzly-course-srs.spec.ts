import { expect, test } from "@playwright/test";

const E2E_QUIZZLY_CRS = process.env.E2E_QUIZZLY_CRS === "1";

test.describe("Lots F1 & F2 — Quizzly Import & SRS (gated)", () => {
  test.skip(
    !E2E_QUIZZLY_CRS,
    "Définir E2E_QUIZZLY_CRS=1 contre un serveur local authentifié pour exécuter."
  );

  test("charge /quizzly/cours et /quizzly/revisions", async ({ page }) => {
    await page.goto("/quizzly/cours");
    await expect(page.getByText(/Quiz depuis mon cours/i)).toBeVisible();
    await page.goto("/quizzly/revisions");
    await expect(page.getByText(/À réviser aujourd'hui/i)).toBeVisible();
  });
});
