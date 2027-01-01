import { expect, test } from "@playwright/test";

test.describe("Lots F1 & F2 — Quizzly Import & SRS", () => {
  test("affiche les liens Cours et Révisions et charge /quizzly/cours et /quizzly/revisions", async ({
    page,
  }) => {
    await page.goto("/quizzly");
    await expect(
      page.getByRole("link", { name: /Cours/i }).first()
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Révisions/i }).first()
    ).toBeVisible();
    await page.goto("/quizzly/cours");
    await expect(page.getByText(/Quiz depuis mon cours/i)).toBeVisible();
    await page.goto("/quizzly/revisions");
    await expect(page.getByText(/À réviser aujourd'hui/i)).toBeVisible();
  });
});
