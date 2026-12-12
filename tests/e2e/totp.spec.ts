import { expect, test } from "@playwright/test";

const E2E_TOTP_ENABLED = process.env.E2E_TOTP_ENABLED === "1";

/**
 * Parcours E2E gated (nécessite une instance locale avec DATABASE_URL et
 * MCP_ENCRYPTION_KEY configurés) : vérifie l'écran de connexion et l'API de
 * statut TOTP sans exposer de secret.
 */
test.describe("Lot A — 2FA TOTP (gated)", () => {
  test.skip(
    !E2E_TOTP_ENABLED,
    "Définir E2E_TOTP_ENABLED=1 avec base + MCP_ENCRYPTION_KEY pour exécuter."
  );

  test("refuse un challenge TOTP sans cookie signé", async ({ request }) => {
    const res = await request.post("/api/auth/totp/challenge", {
      data: { code: "123456" },
    });
    expect(res.status()).toBe(401);
  });

  test("expose l'étape d'identification sur /login", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel(/E-mail ou Nom/i)).toBeVisible();
  });
});
