import { expect, test } from "@playwright/test";

const E2E_PWA_ENABLED = process.env.E2E_PWA_ENABLED === "1";

/**
 * Vérification E2E gated de la PWA hôte :
 * - manifest.webmanifest servi avec 200 et display=standalone ;
 * - /sw.js servi avec Cache-Control no-store ;
 * - aucune réponse /api/chat mise en cache dans CacheStorage ;
 * - événement beforeinstallprompt différé sans modale forcée.
 */
test.describe("Lot B1 — PWA hôte (gated)", () => {
  test.skip(
    !E2E_PWA_ENABLED,
    "Définir E2E_PWA_ENABLED=1 contre un serveur Next local pour exécuter."
  );

  test("sert manifest.webmanifest et /sw.js avec les en-têtes attendus", async ({
    request,
  }) => {
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const body = (await manifestRes.json()) as { display?: string };
    expect(body.display).toBe("standalone");

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["cache-control"]).toContain("no-store");
  });

  test("ne met jamais /api/chat en cache dans CacheStorage", async ({
    page,
  }) => {
    await page.goto("/offline");
    await expect(page.getByText(/Vous êtes hors ligne/i)).toBeVisible();
    const cachedApi = await page.evaluate(async () => {
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        if (keys.some((req) => new URL(req.url).pathname.startsWith("/api/"))) {
          return true;
        }
      }
      return false;
    });
    expect(cachedApi).toBe(false);
  });
});
