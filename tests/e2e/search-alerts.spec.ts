import { expect, test } from "@playwright/test";

const E2E_SEARCH_ALERTS = process.env.E2E_SEARCH_ALERTS === "1";

test.describe("Lot D — Veille mAI Search (gated)", () => {
  test.skip(
    !E2E_SEARCH_ALERTS,
    "Définir E2E_SEARCH_ALERTS=1 contre un serveur local pour exécuter."
  );

  test("refuse l'accès non authentifié à /api/mai-search/alerts et fail-closed sur le cron", async ({
    request,
  }) => {
    const alertsRes = await request.get("/api/mai-search/alerts");
    expect([401, 403]).toContain(alertsRes.status());

    const cronRes = await request.post("/api/cron/mai-search-alerts");
    expect([401, 403]).toContain(cronRes.status());
  });
});
