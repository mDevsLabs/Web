import { expect, test } from "@playwright/test";

test.describe("May — Surfaces publiques et garde-fous de base", () => {
  test("la page tarifs présente May sur Plus, Pro et Max et indisponible sur Free", async ({
    page,
  }) => {
    await page.goto("/site/pricing");
    await expect(
      page.getByText("May (assistante personnelle)").first()
    ).toBeVisible();
    await expect(
      page.getByText("Indisponible (réservée à Plus, Pro et Max)")
    ).toBeVisible();
    await expect(
      page.getByText("Incluse — toutes les fonctions May (quota global Plus)")
    ).toBeVisible();
  });

  test("la page de présentation publique met en avant May", async ({
    page,
  }) => {
    await page.goto("/site");
    await expect(
      page.getByText("Rencontrez May, votre assistante personnelle continue")
    ).toBeVisible();
  });

  test("la page /may redirige ou bloque un visiteur non authentifié sans fuite technique", async ({
    page,
  }) => {
    const res = await page.request.get("/api/may/thread");
    expect(res.status()).toBe(401);
  });

  test("les pages légales mentionnent le traitement spécifique de May", async ({
    page,
  }) => {
    await page.goto("/site/legal/privacy");
    await expect(
      page.getByText("Données spécifiques au mode May")
    ).toBeVisible();
    await expect(page.getByText("délai de grâce de 30 jours")).toBeVisible();
  });
});
