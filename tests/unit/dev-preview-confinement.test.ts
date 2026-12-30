import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isAllowedDevPreviewHost,
  isDevPreviewEnabled,
  isLocalDatabaseUrl,
} from "@/lib/dev/preview";

// BUG-L30 : `resolveMaiSession` accordait l'utilisateur de démo (Max) sans
// revérifier l'hôte, et `MAI_DEV_PREVIEW=true` levait ce contrôle. L'aperçu
// doit être confiné à la boucle locale, au moment même de la résolution.

const { requestHeaders } = vi.hoisted(() => ({
  requestHeaders: { current: new Headers({ host: "localhost:3000" }) },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    delete: () => undefined,
    get: () => undefined,
    set: () => undefined,
  }),
  headers: async () => requestHeaders.current,
}));

import { resolveMaiSession } from "@/lib/auth/session";

beforeEach(() => {
  requestHeaders.current = new Headers({ host: "localhost:3000" });
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("MAI_DEV_PREVIEW", "true");
  vi.stubEnv("MAI_DEV_BIND_HOST", "127.0.0.1");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("CI", "");
  vi.stubEnv("VITEST", "");
  vi.stubEnv("PLAYWRIGHT", "");
  vi.stubEnv("PLAYWRIGHT_TEST_BASE_URL", "");
  vi.stubEnv("CI_PLAYWRIGHT", "");
  vi.stubEnv("DATABASE_URL", "postgres://mai:mai@localhost:5432/mai_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isAllowedDevPreviewHost", () => {
  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "::1"])(
    "accepte la boucle locale %s",
    (host) => {
      expect(isAllowedDevPreviewHost(host)).toBe(true);
    }
  );

  it.each([
    "192.168.1.20:3000",
    "10.0.0.4",
    "0.0.0.0:3000",
    "mai.example.com",
    "",
  ])("refuse l'hôte %j, même avec MAI_DEV_PREVIEW=true", (host) => {
    expect(isAllowedDevPreviewHost(host)).toBe(false);
  });
});

describe("isDevPreviewEnabled — gardes d'environnement", () => {
  it("accepte un développement local avec base locale", () => {
    expect(isDevPreviewEnabled()).toBe(true);
  });

  it("refuse une base distante", () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgres://user:secret@ep-old-fog-pooler.eu.neon.tech/mai"
    );
    expect(isLocalDatabaseUrl()).toBe(false);
    expect(isDevPreviewEnabled()).toBe(false);
  });

  it("refuse Vercel et la CI", () => {
    vi.stubEnv("VERCEL", "1");
    expect(isDevPreviewEnabled()).toBe(false);
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("CI", "true");
    expect(isDevPreviewEnabled()).toBe(false);
  });

  it("considère une URL de base illisible comme non locale", () => {
    expect(isLocalDatabaseUrl("pas-une-url")).toBe(false);
    expect(isLocalDatabaseUrl("")).toBe(true);
  });
});

describe("resolveMaiSession — confinement effectif", () => {
  it("refuse l'utilisateur de démo sur un hôte LAN", async () => {
    requestHeaders.current = new Headers({ host: "192.168.1.20:3000" });

    await expect(resolveMaiSession(null)).resolves.toEqual({
      status: "refused",
    });
  });

  it("accorde l'utilisateur de démo sur localhost", async () => {
    const resolution = await resolveMaiSession(null);

    expect(resolution.status).toBe("ok");
    if (resolution.status === "ok") {
      expect(resolution.user.tier).toBe("Max");
    }
  });

  it("refuse le mode aperçu quand VERCEL est défini", async () => {
    vi.stubEnv("VERCEL", "1");

    await expect(resolveMaiSession(null)).resolves.toEqual({
      status: "refused",
    });
  });

  it("refuse le mode aperçu quand la base est distante", async () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgres://user:secret@ep-old-fog-pooler.eu.neon.tech/mai"
    );

    await expect(resolveMaiSession(null)).resolves.toEqual({
      status: "refused",
    });
  });
});
