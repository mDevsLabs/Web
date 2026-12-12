import { expect, test } from "@playwright/test";

const E2E_PUBLIC_CHAT = process.env.E2E_PUBLIC_CHAT === "1";

test.describe("Lot H — Lien public conversation (gated)", () => {
  test.skip(
    !E2E_PUBLIC_CHAT,
    "Définir E2E_PUBLIC_CHAT=1 contre un serveur local pour exécuter."
  );

  test("renvoie 404 pour un jeton inexistant ou révoqué", async ({
    request,
  }) => {
    const res = await request.get(
      "/c/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    );
    expect(res.status()).toBe(404);
  });
});
