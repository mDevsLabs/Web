import { expect, test } from "@playwright/test";

const E2E_COMPARE = process.env.E2E_COMPARE === "1";

test.describe("Lot I — Comparaison de modèles (gated)", () => {
  test.skip(
    !E2E_COMPARE,
    "Définir E2E_COMPARE=1 contre un serveur local authentifié pour exécuter."
  );

  test("refuse POST /api/chat sans session", async ({ request }) => {
    const res = await request.post("/api/chat", { data: {} });
    expect([401, 403]).toContain(res.status());
  });
});
