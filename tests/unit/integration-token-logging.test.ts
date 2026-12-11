import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * La route d'enregistrement d'un jeton personnel est déjà bien gardée ; elle
 * journalisait pourtant le fournisseur et le compte associé. Les journaux de
 * plateforme sont partagés et durables : le seul fait de tracer un compte
 * d'intégration aide à distinguer un type de clé sensible. Rien de ce qui
 * touche au jeton — valeur, longueur, préfixe, fournisseur — ne doit y entrer.
 */

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: vi.fn(async () => ({
    userId: "user_1",
    user: { id: "user_1" },
  })),
}));

vi.mock("@/lib/mcp/encryption", () => ({
  isEncryptionConfigured: () => true,
}));

vi.mock("@/lib/integrations/providers", () => ({
  getIntegrationProvider: () => ({
    authMode: "token",
    id: "vercel",
    label: "Vercel",
    token: { fields: [], maxLength: 500, minLength: 8 },
  }),
}));

vi.mock("@/lib/integrations/account", () => ({
  resolveAccount: vi.fn(async () => ({
    accountEmail: "compte@exemple.fr",
    accountLabel: "Compte de test",
    providerAccountId: "acct_1",
  })),
}));

vi.mock("@/lib/integrations/repository", () => ({
  storeConnection: vi.fn(async () => ({ id: "conn_1" })),
}));

const TOKEN = "sk-live-tres-secret-0123456789";

describe("sauvegarde d'un jeton d'intégration — journalisation muette", () => {
  let infoSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    infoSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("n'écrit ni valeur, ni longueur, ni fournisseur dans console.info/log", async () => {
    const { POST } = await import(
      "@/app/(chat)/api/integration/[provider]/token/route"
    );
    const response = await POST(
      new NextRequest("http://localhost/api/integration/vercel/token", {
        body: JSON.stringify({ token: TOKEN }),
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
        },
        method: "POST",
      }),
      { params: Promise.resolve({ provider: "vercel" }) }
    );

    expect(response.status).toBe(200);

    const logged = [...infoSpy.mock.calls, ...logSpy.mock.calls]
      .flat()
      .map((value) => String(value))
      .join(" ");

    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain(String(TOKEN.length));
    expect(logged.toLowerCase()).not.toContain("vercel");
    expect(logged).not.toContain("guard=token");
  });
});
