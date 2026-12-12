import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// La détection de session est le point de bascule de toute l'application :
// un utilisateur connecté mais non détecté se retrouve dans une coquille vide
// (historique inaccessible, API en 401, aucun moyen de se déconnecter), et un
// utilisateur non connecté mais détecté le serait.
//
// Durcissement S-06 :
//  1. Si `MAI_JWT_SECRET` est configuré, une signature invalide ou un jeton
//     expiré est refusé LOCALEMENT sur-le-champ (0 appel sortant `/usage`,
//     0 insertion dans `revokedTokens`) afin qu'un flood de jetons forgés ne
//     sature ni la RAM ni l'API distante.
//  2. En l'absence de secret local, la validation délègue à l'API distante
//     avec cache négatif borné sur refus explicite.

// 32 octets minimum : le secret est désormais refusé en deçà (M-07).
const LOCAL_SECRET = "local-secret-for-tests-at-least-32-bytes";
const BACKEND_SECRET = "backend-secret-for-tests-at-least-32-bytes";
const TOKEN = "header.payload.signature";

const cookieValue = { current: TOKEN as string | undefined };
const fetchMock = vi.fn();

// L'état du compte est une autorité DISTINCTE (Neon), testée séparément. En
// VITEST hermétique elle est indisponible, et le fail-closed (M-05) rendrait
// toute session « unreachable » avant même d'exercer la détection.
vi.mock("@/lib/auth/account-state", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/auth/account-state")>();
  return { ...actual, evaluateSessionAuthority: async () => "ok" };
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "mai_session_token" && cookieValue.current !== undefined
        ? { value: cookieValue.current }
        : undefined,
  })),
}));

function signJwt(claims: Record<string, unknown>, secret: string) {
  const b64url = (value: string) =>
    Buffer.from(value)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/[=]+$/, "");
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(claims));
  const data = `${head}.${body}`;
  const signature = createHmac("sha256", secret)
    .update(data)
    .digest("base64url");
  return `${data}.${signature}`;
}

function claims(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    aud: ["mai-web"],
    email: "user@example.com",
    exp: now + 3600,
    iat: now - 120,
    id: "u-1",
    iss: "mai",
    jti: "jti-session-detection",
    tier: "Free",
    typ: "JWT",
    username: "user",
    ver: 0,
    ...overrides,
  };
}

function remoteUser(overrides: Record<string, unknown> = {}) {
  return {
    avatarUrl: null,
    email: "user@example.com",
    id: "u-1",
    limit: 500_000,
    phone: "",
    tier: "Free",
    tokensUsed: 12,
    username: "user",
    weekStart: "2026-09-21",
    ...overrides,
  };
}

// `getMaiUser` mémoïse le secret ET le cache de session : chaque cas repart
// d'une instance fraîche du module.
async function loadSession(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) {
    // `process.env.X = undefined` range la chaîne "undefined" : il faut
    // vraiment supprimer la variable pour simpler son absence.
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  return await import("@/lib/auth/session");
}

function okResponse(body: unknown) {
  return { json: async () => body, ok: true } as unknown as Response;
}

function errorResponse(status = 401) {
  return {
    json: async () => ({ error: "Non authentifié." }),
    ok: false,
    status,
  } as unknown as Response;
}

const BASE_ENV = {
  // `lib/constants.ts` lit l'URL du backend côté serveur dans MAI_API_URL.
  MAI_API_URL: "https://mai.test",
  MAI_JWT_AUDIENCE: undefined,
  MAI_JWT_ISSUER: undefined,
  MAI_JWT_SECRET: LOCAL_SECRET,
};

// Délai porté : chaque cas recharge le module via `vi.resetModules()` suivi d'un
// `import()` dynamique de `lib/auth/session`, qui tire `jose`, la base et les
// constantes. Hors de ce fichier, ce chargement prend quelques dizaines de
// millisecondes ; sous la charge parallèle de la suite complète (85 workers),
// il dépasse le délai par défaut de 5 s et le test échoue sans que rien de
// fonctionnel n'ait changé. On rend le budget explicite plutôt que de laisser
// un échec intermittent que l'on prendra pour une régression.
describe("getMaiUser — détection de session", { timeout: 20_000 }, () => {
  const savedEnv = { ...process.env };
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    cookieValue.current = TOKEN;
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(okResponse(remoteUser()));
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    warn.mockRestore();
    process.env = { ...savedEnv };
  });

  it("valide localement un JWT HS256 signé avec le secret local sans appeler /usage ni Neon", async () => {
    const { getMaiUser } = await loadSession(BASE_ENV);
    cookieValue.current = signJwt(claims({ tier: "Plus" }), LOCAL_SECRET);

    const user = await getMaiUser();

    expect(user?.email).toBe("user@example.com");
    expect(user?.tier).toBe("Plus");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("en mode strict (getMaiUserStrict), l'API émettrice reste l'autorité et son forfait prime sur les claims signés", async () => {
    const { getMaiUserStrict } = await loadSession(BASE_ENV);
    cookieValue.current = signJwt(claims({ tier: "Plus" }), LOCAL_SECRET);

    const user = await getMaiUserStrict();

    expect(user?.email).toBe("user@example.com");
    // Le jeton prétend « Plus », l'API répond « Free » : la base/API tranche en mode strict.
    expect(user?.tier).toBe("Free");
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/usage"))
    ).toHaveLength(1);
  });

  it("refuse localement sans appel /usage ni cache quand la clé locale diverge (S-06)", async () => {
    const { getMaiUser, getRevokedTokensCacheSize } =
      await loadSession(BASE_ENV);
    cookieValue.current = signJwt(claims({ tier: "Max" }), BACKEND_SECRET);
    fetchMock.mockResolvedValue(okResponse(remoteUser({ tier: "Free" })));

    const user = await getMaiUser();

    expect(user).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getRevokedTokensCacheSize()).toBe(0);
  });

  it("refuse immédiatement un jeton à signature forgée sans appel /usage ni mise en cache (S-06)", async () => {
    const { getMaiUser, getRevokedTokensCacheSize } =
      await loadSession(BASE_ENV);
    cookieValue.current = signJwt(
      claims({ id: "forged-id", tier: "Max", username: "forged" }),
      "signature-bidon"
    );
    fetchMock.mockResolvedValue(okResponse(remoteUser()));

    const user = await getMaiUser();

    expect(user).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getRevokedTokensCacheSize()).toBe(0);
  });

  it("délègue à l'API distante quand aucun secret local n'est configuré (sans emprunter les claims du payload)", async () => {
    const { getMaiUser } = await loadSession({
      ...BASE_ENV,
      MAI_JWT_SECRET: undefined,
    });
    cookieValue.current = signJwt(
      claims({ id: "forged-id", tier: "Max", username: "forged" }),
      BACKEND_SECRET
    );

    const user = await getMaiUser();

    expect(user?.id).toBe("u-1");
    expect(user?.username).toBe("user");
    expect(user?.tier).toBe("Free");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://mai.test/usage",
      expect.objectContaining({
        headers: { Authorization: `Bearer ${cookieValue.current}` },
      })
    );
  });

  it("refuse un jeton que le backend refuse, et mémorise le refus (mode sans secret local)", async () => {
    const { getMaiUser } = await loadSession({
      ...BASE_ENV,
      MAI_JWT_SECRET: undefined,
    });
    cookieValue.current = signJwt(claims(), BACKEND_SECRET);
    fetchMock.mockResolvedValue(errorResponse());

    expect(await getMaiUser()).toBeNull();
    const callsAfterFirst = fetchMock.mock.calls.length;

    // Cache négatif : le backend n'est pas réinterrogé à chaque requête.
    expect(await getMaiUser()).toBeNull();
    expect(fetchMock.mock.calls).toHaveLength(callsAfterFirst);
  });

  it("ne mémorise PAS une panne réseau comme un refus (mode sans secret local)", async () => {
    const { getMaiUser } = await loadSession({
      ...BASE_ENV,
      MAI_JWT_SECRET: undefined,
    });
    cookieValue.current = signJwt(claims(), BACKEND_SECRET);
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await getMaiUser()).toBeNull();

    // Le réseau revient : la session doit être reconnue sans attendre.
    fetchMock.mockResolvedValue(okResponse(remoteUser()));
    expect((await getMaiUser())?.email).toBe("user@example.com");
  });

  it("refuse localement un jeton expiré quand le secret local est configuré", async () => {
    const { getMaiUser, getRevokedTokensCacheSize } =
      await loadSession(BASE_ENV);
    cookieValue.current = signJwt(
      claims({ exp: Math.floor(Date.now() / 1000) - 60 }),
      LOCAL_SECRET
    );
    fetchMock.mockResolvedValue(errorResponse());

    expect(await getMaiUser()).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/usage"))
    ).toHaveLength(0);
    expect(getRevokedTokensCacheSize()).toBe(0);
  });

  it("ne renvoie aucun utilisateur sans cookie", async () => {
    const { getMaiUser } = await loadSession(BASE_ENV);
    cookieValue.current = undefined;

    expect(await getMaiUser()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("trace le motif du repli distant en développement (sans secret local)", async () => {
    const { getMaiUser } = await loadSession({
      ...BASE_ENV,
      MAI_JWT_SECRET: undefined,
    });
    cookieValue.current = signJwt(claims(), BACKEND_SECRET);

    await getMaiUser();

    const messages = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(
      messages.some(
        (message: string) =>
          message.includes("[auth]") && message.includes("API distante")
      )
    ).toBe(true);
    // Jamais de jeton complet dans les journaux.
    expect(messages.join(" ")).not.toContain(cookieValue.current as string);
  });
});
