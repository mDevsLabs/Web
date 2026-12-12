import { expect, test } from "@playwright/test";

const E2E_STT_ENABLED = process.env.E2E_STT_ENABLED === "1";

test.describe("Lot C — Transcription audio serveur (gated)", () => {
  test.skip(
    !E2E_STT_ENABLED,
    "Définir E2E_STT_ENABLED=1 contre un serveur local authentifié pour exécuter."
  );

  test("refuse un appel non authentifié en 401", async ({ request }) => {
    const res = await request.post("/api/audio/transcriptions");
    expect([401, 403]).toContain(res.status());
  });
});
