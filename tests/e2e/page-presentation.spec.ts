import { expect, test } from "@playwright/test";

const E2E_PAGE_SLIDES = process.env.E2E_PAGE_SLIDES === "1";

test.describe("Lot G — Export Page en présentation (gated)", () => {
  test.skip(
    !E2E_PAGE_SLIDES,
    "Définir E2E_PAGE_SLIDES=1 contre un serveur local authentifié pour exécuter."
  );

  test("refuse l'export sans session", async ({ request }) => {
    const res = await request.get(
      "/api/pages/00000000-0000-0000-0000-000000000000/export?format=slides-pdf"
    );
    expect([401, 403, 404]).toContain(res.status());
  });
});
