import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe("storeConnection — identifiant UUID explicite (prévention 23502)", () => {
  const originalKey = process.env.MCP_ENCRYPTION_KEY;
  let capturedValues: Record<string, unknown> | null = null;

  beforeEach(() => {
    capturedValues = null;
    process.env.MCP_ENCRYPTION_KEY = Buffer.alloc(32, 4).toString("base64");
    vi.resetModules();

    vi.doMock("@/lib/db/queries", () => ({
      getDb: async () => ({
        insert: () => ({
          values: (row: Record<string, unknown>) => {
            capturedValues = row;
            return {
              onConflictDoUpdate: () => ({
                returning: async () => [row],
              }),
            };
          },
        }),
        select: () => ({
          from: () => ({
            where: async () => [],
          }),
        }),
      }),
    }));
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.MCP_ENCRYPTION_KEY;
    } else {
      process.env.MCP_ENCRYPTION_KEY = originalKey;
    }
    vi.restoreAllMocks();
  });

  it("fournit un UUID explicite dans `id` lors de l'insertion d'une connexion OAuth", async () => {
    const { storeConnection } = await import("@/lib/integrations/repository");
    const saved = await storeConnection({
      accessToken: "oauth-token-huggingface",
      accountEmail: "dev@exemple.fr",
      accountLabel: "Hugging Face",
      expiresAt: null,
      provider: "huggingface",
      providerAccountId: "hf-user-1",
      refreshToken: "refresh-token-1",
      scopes: "openid profile read-repos",
      userId: "user-42",
    });

    expect(saved).toBeDefined();
    expect(typeof capturedValues?.id).toBe("string");
    expect(capturedValues?.id).toMatch(UUID_V4_RE);
    expect(capturedValues?.provider).toBe("huggingface");
  });

  it("R-01b : refuse une installation GitHub App déjà liée activement à un autre compte", async () => {
    vi.resetModules();
    vi.doMock("@/lib/db/queries", () => ({
      getDb: async () => ({
        insert: () => {
          throw new Error("insert ne doit pas être appelé en cas de conflit");
        },
        select: () => ({
          from: () => ({
            where: async () => [{ id: "conn-victim", userId: "user-victim" }],
          }),
        }),
        transaction: async <T>(
          fn: (tx: {
            insert: () => never;
            select: () => {
              from: () => {
                where: () => Promise<Array<{ id: string; userId: string }>>;
              };
            };
          }) => Promise<T>
        ) =>
          fn({
            insert: () => {
              throw new Error(
                "insert ne doit pas être appelé en cas de conflit"
              );
            },
            select: () => ({
              from: () => ({
                where: async () => [
                  { id: "conn-victim", userId: "user-victim" },
                ],
              }),
            }),
          }),
      }),
    }));

    const { IntegrationInstallationConflictError, storeConnection } =
      await import("@/lib/integrations/repository");

    await expect(
      storeConnection({
        accessToken: "gh-app-installation:12345",
        accountEmail: null,
        accountLabel: "org-victime",
        authKind: "github_app",
        expiresAt: null,
        installationId: "12345",
        provider: "github",
        providerAccountId: "inst:12345",
        refreshToken: null,
        scopes: "all",
        userId: "user-attacker",
      })
    ).rejects.toBeInstanceOf(IntegrationInstallationConflictError);
  });
});
