import { expect, test } from "@playwright/test";

const E2E_BRIEFING = process.env.E2E_BRIEFING === "1";

test.describe("Lot E — Briefing quotidien (gated)", () => {
  test.skip(
    !E2E_BRIEFING,
    "Définir E2E_BRIEFING=1 contre un serveur local authentifié pour exécuter."
  );

  test("affiche le bloc Briefing quotidien sur /planning", async ({ page }) => {
    await page.goto("/planning");
    await expect(page.getByText(/Briefing quotidien/i)).toBeVisible();
  });
});
