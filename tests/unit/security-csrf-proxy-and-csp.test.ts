import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildContentSecurityPolicy } from "@/lib/security/csp";
import {
  origineConfiance,
  resoudreOrigineRequete,
} from "@/lib/security/origine-confiance-pure";
import {
  doitAppliquerGardeCsrfProxy,
  estPrefixeApiAutonome,
  routeAutoriseFramesAppsCommunaute,
} from "@/lib/security/proxy-policy";
import { isSameOriginRequest } from "@/lib/site/auth-http";

const ROOT = process.cwd();

describe("Sécurité — Politique CSRF centralisée du proxy", () => {
  it("impose la garde CSRF sur toute mutation /api/* navigateur non exemptée", () => {
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "POST",
        normalizedPath: "/api/chat",
      })
    ).toBe(true);

    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "POST",
        normalizedPath: "/api/agent/runs/run-1/approval",
      })
    ).toBe(true);

    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: false,
        method: "POST",
        normalizedPath: "/api/site/v1/auth/login",
      })
    ).toBe(true);
  });

  it("n'applique jamais la garde CSRF aux lectures GET/HEAD/OPTIONS ni hors /api", () => {
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "GET",
        normalizedPath: "/api/chat",
      })
    ).toBe(false);

    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "POST",
        normalizedPath: "/site",
      })
    ).toBe(false);
  });

  it("exempte uniquement les routes machine-à-machine prévues (crons, webhooks, CSP, CLI Bearer sans cookie)", () => {
    expect(estPrefixeApiAutonome("/api/webhooks/connectors/github")).toBe(true);

    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: false,
        method: "POST",
        normalizedPath: "/api/cron/hourly",
      })
    ).toBe(false);

    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: false,
        method: "POST",
        normalizedPath: "/api/webhooks/connectors/github",
      })
    ).toBe(false);

    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: false,
        method: "POST",
        normalizedPath: "/api/security/csp-report",
      })
    ).toBe(false);

    // Appel CLI Bearer sans cookie : autorisé sans Origin navigateur
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: true,
        hasSessionCookie: false,
        method: "POST",
        normalizedPath: "/api/code/devices/heartbeat",
      })
    ).toBe(false);

    // Même route avec un cookie navigateur : CSRF obligatoire
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: true,
        hasSessionCookie: true,
        method: "POST",
        normalizedPath: "/api/code/devices/heartbeat",
      })
    ).toBe(true);

    // Tentative de traversée de chemin : jamais exemptée
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "POST",
        normalizedPath: "/api/cron/../chat",
      })
    ).toBe(true);
  });
});

describe("Sécurité — Durcissement isSameOriginRequest & origineConfiance", () => {
  it("refuse les mutations sans Origin ni sec-fetch-site (fail-closed)", () => {
    const req = new Request("https://mai.example/api/site/v1/auth/login", {
      method: "POST",
    });
    expect(origineConfiance(req)).toBe(false);
    expect(isSameOriginRequest(req)).toBe(false);
  });

  it("refuse une origine cross-site ou un protocole différent (http vs https)", () => {
    const crossSite = new Request(
      "https://mai.example/api/site/v1/auth/login",
      {
        headers: {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
        },
        method: "POST",
      }
    );
    expect(isSameOriginRequest(crossSite)).toBe(false);

    const downgradeScheme = new Request(
      "https://mai.example/api/site/v1/auth/login",
      {
        headers: {
          host: "mai.example",
          origin: "http://mai.example",
        },
        method: "POST",
      }
    );
    expect(isSameOriginRequest(downgradeScheme)).toBe(false);
  });

  it("accepte une mutation same-origin exacte", () => {
    const okReq = new Request("https://mai.example/api/site/v1/auth/login", {
      headers: {
        origin: "https://mai.example",
        "sec-fetch-site": "same-origin",
      },
      method: "POST",
    });
    expect(isSameOriginRequest(okReq)).toBe(true);
  });

  it("accepte une mutation locale 127.0.0.1 lorsque request.url utilise l'hôte d'écoute interne (localhost / 0.0.0.0)", () => {
    const devReq = new Request(
      "http://localhost:3000/api/auth/totp/challenge",
      {
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "sec-fetch-site": "same-origin",
        },
        method: "POST",
      }
    );
    expect(origineConfiance(devReq)).toBe(true);
    expect(resoudreOrigineRequete(devReq)).toBe("http://127.0.0.1:3000");

    const wildcardReq = new Request("http://0.0.0.0:3000/api/chat", {
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
        "sec-fetch-site": "same-origin",
      },
      method: "POST",
    });
    expect(origineConfiance(wildcardReq)).toBe(true);
  });

  it("accepte une mutation derrière un reverse proxy HTTPS (x-forwarded-host + x-forwarded-proto) et refuse toute rétrogradation ou hôte malformé", () => {
    const proxiedReq = new Request(
      "http://127.0.0.1:3000/api/auth/totp/challenge",
      {
        headers: {
          host: "127.0.0.1:3000",
          origin: "https://m-ai.fr",
          "sec-fetch-site": "same-origin",
          "x-forwarded-host": "m-ai.fr:443",
          "x-forwarded-proto": "https",
        },
        method: "POST",
      }
    );
    expect(origineConfiance(proxiedReq)).toBe(true);
    expect(resoudreOrigineRequete(proxiedReq)).toBe("https://m-ai.fr");

    const forgedDowngrade = new Request("https://m-ai.fr/api/chat", {
      headers: {
        host: "m-ai.fr",
        origin: "http://m-ai.fr",
        "x-forwarded-proto": "http",
      },
      method: "POST",
    });
    expect(origineConfiance(forgedDowngrade)).toBe(false);

    const malformedHost = new Request("https://m-ai.fr/api/chat", {
      headers: {
        origin: "https://evil.example",
        "x-forwarded-host": "evil.example/api",
      },
      method: "POST",
    });
    expect(origineConfiance(malformedHost)).toBe(false);

    const crossOriginBehindProxy = new Request(
      "http://127.0.0.1:3000/api/auth/totp/challenge",
      {
        headers: {
          host: "127.0.0.1:3000",
          origin: "https://attacker.example",
          "x-forwarded-host": "m-ai.fr",
          "x-forwarded-proto": "https",
        },
        method: "POST",
      }
    );
    expect(origineConfiance(crossOriginBehindProxy)).toBe(false);
  });
});

describe("Sécurité — Proxy bloque réellement les POST cross-origin & resserre frame-src", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.EDGE_CONFIG;
    delete process.env.GLOBAL_CONFIG;
    delete process.env.REDIS_URL;
    process.env.MAINTENANCE_ENABLED = "false";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...savedEnv };
  });

  it("renvoie 403 dans proxy.ts sur une mutation /api/chat cross-origin", async () => {
    const { proxy } = await import("@/proxy");
    const req = new NextRequest("https://mai.example/api/chat", {
      headers: {
        origin: "https://attacker.example",
        "sec-fetch-site": "cross-site",
      },
      method: "POST",
    });
    const res = await proxy(req);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("access_denied");
  });

  it("retire le wildcard https: de frame-src hors /tools/** et l'autorise sur /tools/**", () => {
    const defaultPolicy = buildContentSecurityPolicy({
      isDev: false,
      nonce: "n1",
    });
    const toolsPolicy = buildContentSecurityPolicy({
      allowCommunityAppFrames: true,
      isDev: false,
      nonce: "n2",
    });

    const getFrameSrc = (csp: string) =>
      csp
        .split("; ")
        .find((entry) => entry.startsWith("frame-src "))
        ?.slice("frame-src ".length)
        .split(" ") ?? [];

    expect(getFrameSrc(defaultPolicy)).not.toContain("https:");
    expect(getFrameSrc(toolsPolicy)).toContain("https:");

    expect(routeAutoriseFramesAppsCommunaute("/tools")).toBe(true);
    expect(routeAutoriseFramesAppsCommunaute("/tools/plugins/abc")).toBe(true);
    expect(routeAutoriseFramesAppsCommunaute("/site")).toBe(false);
    expect(routeAutoriseFramesAppsCommunaute("/chat/123")).toBe(false);
  });

  it("applique enforceApiRateLimit sur les routes mutantes Music, Chats et Apps", () => {
    const rateLimitedRoutes = [
      "app/api/music/playlists/route.ts",
      "app/api/music/playlists/[id]/route.ts",
      "app/api/music/playlists/[id]/duplicate/route.ts",
      "app/api/music/playlists/[id]/transfer/route.ts",
      "app/api/music/favorites/route.ts",
      "app/api/music/preferences/route.ts",
      "app/api/music/share/[token]/route.ts",
      "app/(chat)/api/chats/[id]/fork/route.ts",
      "app/(chat)/api/chats/[id]/execute-plan/route.ts",
      "app/(chat)/api/chats/[id]/share/route.ts",
      "app/(chat)/api/apps/route.ts",
      "app/(chat)/api/apps/[id]/route.ts",
      "app/(chat)/api/apps/[id]/test/route.ts",
      "app/(chat)/api/apps/[id]/install/route.ts",
      "app/(chat)/api/apps/[id]/publish/route.ts",
    ];
    for (const rel of rateLimitedRoutes) {
      const content = readFileSync(path.join(ROOT, rel), "utf8");
      expect(content, `${rel} doit appliquer enforceApiRateLimit`).toContain(
        "enforceApiRateLimit"
      );
    }
  });
});
