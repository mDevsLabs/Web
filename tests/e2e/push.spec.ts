import { expect, test } from "@playwright/test";

const E2E_PUSH_ENABLED = process.env.E2E_PUSH_ENABLED === "1";

/**
 * Vérification E2E gated du flux Web Push & digest (désinscription en un clic
 * refuse un jeton falsifié).
 */
test.describe("Lot B2 — Web Push & Digest (gated)", () => {
  test.skip(
    !E2E_PUSH_ENABLED,
    "Définir E2E_PUSH_ENABLED=1 contre un serveur local pour exécuter."
  );

  test("refuse un jeton de désinscription digest invalide", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/notifications/digest/unsubscribe?token=invalide.sig"
    );
    expect(res.status()).toBe(400);
  });
});
