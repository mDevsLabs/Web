import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { type AnyNode, parse } from "acorn";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function source(file: string) {
  return readFileSync(path.join(ROOT, file), "utf8");
}

function parseModuleAst(text: string) {
  const stripped = stripTypeScriptTypes(text, { mode: "strip" });
  const program = parse(stripped, {
    ecmaVersion: "latest",
    sourceType: "module",
  });
  return { program, stripped };
}

function walkAst(
  node: unknown,
  parent: AnyNode | null,
  visitor: (current: AnyNode, currentParent: AnyNode | null) => void
) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) {
      walkAst(item, parent, visitor);
    }
    return;
  }
  const record = node as Record<string, unknown>;
  if (typeof record.type === "string") {
    const astNode = node as AnyNode;
    visitor(astNode, parent);
    for (const [key, value] of Object.entries(record)) {
      if (key === "type" || key === "start" || key === "end") continue;
      walkAst(value, astNode, visitor);
    }
    return;
  }
  for (const value of Object.values(record)) {
    walkAst(value, parent, visitor);
  }
}

function loadIsolated(file: string, stubs: Record<string, unknown> = {}) {
  let text = source(file);
  if (file === "config.ts") {
    const { program, stripped } = parseModuleAst(text);
    text = program.body
      .filter((node) => {
        const decl =
          node.type === "ExportNamedDeclaration" ? node.declaration : node;
        if (!decl) return false;
        if (decl.type === "FunctionDeclaration") {
          return [
            "rateLimit",
            "rateLimitBucketCount",
            "resetRateLimitBucketsForTests",
            "purgeExpiredRateBuckets",
            "resolveTrustedProxyCount",
            "randomIntInclusive",
            "generateNumericCode",
            "clientIp",
            "normalizeIp",
          ].includes(decl.id?.name ?? "");
        }
        return (
          decl.type === "VariableDeclaration" &&
          decl.declarations.some(
            (declaration) =>
              declaration.id.type === "Identifier" &&
              [
                "rateBuckets",
                "MAX_RATE_LIMIT_BUCKETS",
                "RATE_LIMIT_SWEEP_INTERVAL_MS",
                "lastRateLimitSweepAt",
                "DEFAULT_TRUSTED_PROXY_COUNT",
                "IPV4_RE",
                "IPV6_RE",
              ].includes(declaration.id.name)
          )
        );
      })
      .map((node) => stripped.slice(node.start, node.end))
      .join("\n");
  }
  const { code, warnings } = transformSync(text, {
    format: "cjs",
    loader: "ts",
    sourcefile: file,
    target: "es2022",
  });
  expect(warnings).toEqual([]);
  const mod: { exports: Record<string, any> } = { exports: {} };
  runInNewContext(code, {
    console: { error: vi.fn(), warn: vi.fn() },
    crypto: webcrypto,
    Date,
    // Les fichiers racine tournent sur Val Town (Deno). `Deno.env` est un
    // ambiant de la plateforme : sans ce stub, tout handler qui le lit explose
    // en `ReferenceError: Deno is not defined` et le test échoue pour une
    // raison qui n'a rien à voir avec ce qu'il vérifie.
    Deno: { env: { get: () => undefined } },
    exports: mod.exports,
    module: mod,
    require: (name: string) => {
      if (!Object.hasOwn(stubs, name)) {
        throw new Error(`Unstubbed dependency: ${name}`);
      }
      return stubs[name];
    },
  });
  return mod.exports;
}

const D = (expr: string) => `\${${expr}}`;
const T = (label: string, expr: string) => `\`${label}:${D(expr)}\``;

// `auth.ts` n'utilise plus le limiteur SYNCHRONE : `/verify-code` a rejoint les
// compteurs partagés entre isolates (voir le test dédié plus bas).
const CALLS = [
  ["vibe-posts-crud.ts", [`${T("post", "userId")}, 10, 5 * 60_000`]],
  ["vibe-posts-engage.ts", [`${T("mai-cmd", "userId")}, 5, 60_000`]],
  ["vibe-mai-execute.ts", [`${T("mai-execute", "userId")}, 30, 60_000`]],
  [
    "vibe-ai.ts",
    [
      `${T("ai-text", "userId")}, action === "complete" ? 40 : 20, 60_000`,
      `${T("ai-translate", "userId")}, 20, 60_000`,
    ],
  ],
  ["vibe-users.ts", [`${T("pv", "viewerId}:${targetId")}, 1, 60_000`]],
] as const;

function context(
  pathname: string,
  headers: Record<string, string> = {},
  method = "POST"
) {
  return {
    json: (body: unknown, status = 200) => ({ body, status }),
    req: {
      header: (name: string) => headers[name.toLowerCase()],
      method,
      path: pathname,
      query: () => undefined,
    },
    res: { status: 200 },
    set: vi.fn(),
  };
}

describe("bounded root backend audit", () => {
  it.each(CALLS)(
    "%s consumes every limiter result and keeps its original key and window",
    (file, expected) => {
      const { program, stripped } = parseModuleAst(source(file));
      const calls: string[] = [];
      walkAst(program, null, (node, parent) => {
        if (
          node.type === "CallExpression" &&
          node.callee.type === "Identifier" &&
          node.callee.name === "rateLimit"
        ) {
          // `rateLimit` est SYNCHRONE (config.ts) : exiger un `await` était
          // impossible à satisfaire, et échouait pour une raison sans rapport avec
          // ce que le test prétend vérifier. Le vrai risque sur un limiteur
          // synchrone est l'appel « flottant » — `rateLimit(...)` seul en
          // statement, qui consomme un quota sans jamais bloquer la requête. On
          // vérifie donc que la valeur de retour sert bien de condition.
          expect(
            parent?.type === "BinaryExpression" ||
              parent?.type === "UnaryExpression",
            `${file} : appel à rateLimit() dont le retour n'est pas utilisé comme condition`
          ).toBe(true);
          calls.push(
            node.arguments
              .map((arg) => stripped.slice(arg.start, arg.end))
              .join(", ")
          );
        }
      });
      expect(calls).toEqual(expected);
    }
  );

  it.each([60_000, 5 * 60_000, 15 * 60_000])(
    "enforces limits and expires at %i ms",
    async (windowMs) => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
      try {
        const { rateLimit } = loadIsolated("config.ts");
        expect(rateLimit("post:1", 2, windowMs)).toBe(true);
        expect(rateLimit("post:1", 2, windowMs)).toBe(true);
        expect(rateLimit("post:1", 2, windowMs)).toBe(false);
        expect(rateLimit("post:2", 2, windowMs)).toBe(true);
        expect(rateLimit("ai-text:1", 2, windowMs)).toBe(true);
        clock.mockReturnValue(1000 + windowMs - 1);
        expect(rateLimit("post:1", 2, windowMs)).toBe(false);
        clock.mockReturnValue(1000 + windowMs);
        expect(rateLimit("post:1", 2, windowMs)).toBe(true);
      } finally {
        clock.mockRestore();
      }
    }
  );

  it("borne le nombre de seaux et purge les fenêtres expirées", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      const {
        MAX_RATE_LIMIT_BUCKETS,
        rateLimit,
        rateLimitBucketCount,
        resetRateLimitBucketsForTests,
      } = loadIsolated("config.ts");
      resetRateLimitBucketsForTests();

      // Un flot de clés distinctes (IP, comptes) ne doit pas faire croître la
      // Map sans borne.
      for (let i = 0; i < MAX_RATE_LIMIT_BUCKETS + 250; i++) {
        rateLimit(`flood:${i}`, 5, 60_000);
      }
      expect(rateLimitBucketCount()).toBeLessThanOrEqual(
        MAX_RATE_LIMIT_BUCKETS
      );

      // 61 s plus tard, le balayage périodique libère toutes les fenêtres
      // expirées ; seule la nouvelle clé reste.
      clock.mockReturnValue(1000 + 61_000);
      expect(rateLimit("fresh", 5, 60_000)).toBe(true);
      expect(rateLimitBucketCount()).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("génère des codes OTP de longueur exacte, sans borne dépassée", async () => {
    const { generateNumericCode } = loadIsolated("config.ts");
    // Les deux parcours (émission et réémission) passent par ce générateur.
    expect(
      source("config.ts").match(/generateNumericCode\(length\)/g)
    ).toHaveLength(2);
    for (const length of [6, 8]) {
      const min = 10 ** (length - 1);
      const max = 10 ** length - 1;
      for (let i = 0; i < 500; i++) {
        const code = generateNumericCode(length);
        expect(code).toMatch(new RegExp(`^\\d{${length}}$`));
        expect(Number(code)).toBeGreaterThanOrEqual(min);
        expect(Number(code)).toBeLessThanOrEqual(max);
      }
    }
  });

  it("separates IPs and viewer-target pairs", async () => {
    const { clientIp, rateLimit } = loadIsolated("config.ts");
    const ip = clientIp(
      context("/login", { "x-forwarded-for": "192.0.2.1, 192.0.2.2" })
    );
    // Dernière entrée de X-Forwarded-For : celle ajoutée par le proxy de bord.
    expect(ip).toBe("192.0.2.2");
    // Une première entrée forgée ne change pas l'adresse retenue.
    expect(
      clientIp(
        context("/login", { "x-forwarded-for": "6.6.6.6, 198.51.100.7" })
      )
    ).toBe("198.51.100.7");
    expect(rateLimit(`login:${ip}`, 1, 60_000)).toBe(true);
    expect(rateLimit(`login:${ip}`, 1, 60_000)).toBe(false);
    expect(rateLimit("login:192.0.2.1", 1, 60_000)).toBe(true);
    expect(rateLimit("pv:1:2", 1, 60_000)).toBe(true);
    expect(rateLimit("pv:1:2", 1, 60_000)).toBe(false);
    expect(rateLimit("pv:1:3", 1, 60_000)).toBe(true);
    expect(rateLimit("pv:2:3", 1, 60_000)).toBe(true);
  });

  it("auth.ts borne les parcours de sécurité avec le limiteur partagé", () => {
    const auth = source("auth.ts");
    // Compteur partagé entre isolates pour inscription, connexion,
    // vérification de code et renvoi de code.
    const clefs = [
      /register:\$\{clientIp\(c\)\}/,
      // Connexion bornée par IP ET par compte : un pool d'IP ne contourne pas
      // la seconde borne.
      /login:ip:\$\{clientIp\(c\)\}/,
      /login:account:\$\{cleanUser\}/,
      /verify-login:ip:/,
      /verify-login:account:/,
      /resend-code:ip:/,
      /resend-code:account:/,
      /verify-code:\$\{userId\}/,
      // Brute-force du mot de passe actuel depuis un JWT volé.
      /update-profile:pwd:\$\{userId\}/,
    ];
    for (const clef of clefs) {
      expect(auth, String(clef)).toMatch(clef);
    }
    expect(
      (auth.match(/rateLimitShared\(/g) ?? []).length
    ).toBeGreaterThanOrEqual(7);
  });

  it("registers every alias for all five supported methods", () => {
    const { createRegisterMulti } = loadIsolated("vibe-common.ts", {
      "./config.ts": {},
    });
    const app = {
      delete: vi.fn(),
      get: vi.fn(),
      patch: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
    };
    const register = createRegisterMulti(app);
    const handler = vi.fn();
    for (const method of ["get", "post", "delete", "patch", "put"] as const) {
      register(method, ["/first", "/second"], handler);
      expect(app[method].mock.calls).toEqual([
        ["/first", handler],
        ["/second", handler],
      ]);
    }
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
    "10",
    null,
    true,
  ])("rejects invalid usage %s before accessing DB", async (tokens) => {
    const sql = vi.fn().mockResolvedValue([]);
    const getDb = vi.fn(() => sql);
    const { registerVibeSettingsRoutes } = loadIsolated("vibe-settings.ts", {
      "./config.ts": {
        extractToken: () => "stub-token",
        getDb,
        getWeekData: () => ({ weekStartStr: "2026-09-14" }),
        verifyToken: async () => ({ sub: "1" }),
      },
      "./vibe-tools.ts": {},
    });
    const register = vi.fn();
    registerVibeSettingsRoutes({}, register);
    const handler = register.mock.calls.find((call) =>
      call[1].includes("/usage/log")
    )?.[2];
    expect(handler).toBeTypeOf("function");
    const c = context("/usage/log");
    const result = await handler({
      ...c,
      req: { ...c.req, json: async () => ({ tokens }) },
    });
    expect(result.status).toBe(400);
    expect(result.body.success).toBe(false);
    expect(getDb).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  it.each([0, 10, undefined])(
    "preserves valid/default usage %s with stubbed persistence",
    async (tokens) => {
      const sql = vi.fn().mockResolvedValue([]);
      const { registerVibeSettingsRoutes } = loadIsolated("vibe-settings.ts", {
        "./config.ts": {
          extractToken: () => "stub-token",
          getDb: () => sql,
          getWeekData: () => ({ weekStartStr: "2026-09-14" }),
          verifyToken: async () => ({ sub: "1" }),
        },
        "./vibe-tools.ts": {},
      });
      const register = vi.fn();
      registerVibeSettingsRoutes({}, register);
      const handler = register.mock.calls.find((call) =>
        call[1].includes("/usage/log")
      )?.[2];
      const c = context("/usage/log");
      expect(
        await handler({
          ...c,
          req: { ...c.req, json: async () => ({ tokens }) },
        })
      ).toEqual({
        body: { logged: true, success: true },
        status: 200,
      });
      expect(sql).toHaveBeenCalledTimes(2);
      expect(sql.mock.calls[0][3]).toBe(tokens ?? 10);
    }
  );

  it.each(["initial-query", "db-init", "jwt-user-query"])(
    "returns 503 without next on %s failure",
    async (failure) => {
      const sql = vi.fn();
      if (failure === "jwt-user-query") sql.mockResolvedValueOnce([]);
      sql.mockRejectedValue(new Error("stub DB failure"));
      const getDb = () => {
        if (failure === "db-init") throw new Error("stub init failure");
        return sql;
      };
      const { registerMiddleware } = loadIsolated("api-middleware.ts", {
        "./api-quota.ts": {
          releaseApiRequestQuota: vi.fn(),
          reserveApiQuotaOrRefuse: vi.fn(async () => ({
            limit: 500,
            remaining: 499,
            status: "reserved",
            used: 0,
          })),
        },
        "./auth-revocation.ts": {
          AccountBlockedError: class AccountBlockedError extends Error {},
          AccountNotFoundError: class AccountNotFoundError extends Error {},
          AuthAuthorityUnavailableError: class AuthAuthorityUnavailableError extends Error {},
        },
        "./config.ts": {
          getDb,
          getTierRequestLimit: () => 500,
          getUserQuotaBoost: async () => 0,
          getWeekData: () => ({
            nextResetIso: "2026-09-21T00:00:00.000Z",
            weekStartStr: "2026-09-14",
          }),
          normalizeTier: (tier: string) => tier || "Free",
          verifyToken: async () => ({ sub: "1", tier: "Plus" }),
        },
      });
      const use = vi.fn();
      registerMiddleware({ use });
      const middleware = use.mock.calls[0][1];
      for (const pathname of ["/v1/chat/completions", "/v1/models"]) {
        const next = vi.fn();
        const c = context(pathname, { authorization: "Bearer stub-token" });
        expect(await middleware(c, next)).toEqual({
          body: { error: "Authentication service unavailable." },
          status: 503,
        });
        expect(next).not.toHaveBeenCalled();
        expect(c.set).not.toHaveBeenCalled();
      }
    }
  );

  it("keeps invalid credentials at 403 and public anonymous access working", async () => {
    const { registerMiddleware } = loadIsolated("api-middleware.ts", {
      "./api-quota.ts": {
        releaseApiRequestQuota: vi.fn(),
        reserveApiQuotaOrRefuse: vi.fn(),
      },
      "./auth-revocation.ts": {
        AccountBlockedError: class AccountBlockedError extends Error {},
        AccountNotFoundError: class AccountNotFoundError extends Error {},
        AuthAuthorityUnavailableError: class AuthAuthorityUnavailableError extends Error {},
      },
      "./config.ts": {
        getDb: () => vi.fn().mockResolvedValue([]),
        getTierRequestLimit: () => 500,
        getUserQuotaBoost: async () => 0,
        getWeekData: () => ({
          nextResetIso: "2026-09-21T00:00:00.000Z",
          weekStartStr: "2026-09-14",
        }),
        normalizeTier: (tier: string) => tier || "Free",
        verifyToken: vi.fn().mockRejectedValue(new Error("stub invalid token")),
      },
    });
    const use = vi.fn();
    registerMiddleware({ use });
    const middleware = use.mock.calls[0][1];
    const next = vi.fn();
    expect(
      (
        await middleware(
          context("/v1/chat/completions", {
            authorization: "Bearer stub-token",
          }),
          next
        )
      ).status
    ).toBe(403);
    expect(next).not.toHaveBeenCalled();
    // Une route publique ne l'est qu'en LECTURE : `GET /v1/models` passe sans
    // identité, un `POST` sur le même chemin reste privé.
    await middleware(context("/v1/models", {}, "GET"), next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
