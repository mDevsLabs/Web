import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function source(file: string) {
  return readFileSync(path.join(ROOT, file), "utf8");
}

/**
 * Charge un module racine (Deno/Val Town) dans un contexte isolé. Les imports
 * de plateforme sont remplacés par des doubles : ces modules ne peuvent pas
 * être importés directement par Vitest (`https://esm.town/...`).
 */
function loadIsolated(
  file: string,
  stubs: Record<string, unknown> = {},
  globals: Record<string, unknown> = {}
) {
  const { code, warnings } = transformSync(source(file), {
    format: "cjs",
    loader: "ts",
    sourcefile: file,
    target: "es2022",
  });
  expect(warnings).toEqual([]);
  const mod: { exports: Record<string, any> } = { exports: {} };
  runInNewContext(code, {
    Date,
    Deno: { env: { get: () => undefined } },
    JSON,
    Math,
    Promise,
    console: { error: vi.fn(), warn: vi.fn() },
    crypto: webcrypto,
    exports: mod.exports,
    module: mod,
    process: { env: {} },
    require: (name: string) => {
      if (name === "npm:zod@4") return { z };
      if (!Object.hasOwn(stubs, name)) {
        throw new Error(`Unstubbed dependency: ${name}`);
      }
      return stubs[name];
    },
    ...globals,
  });
  return mod.exports;
}

function captureApp(methods: Array<"delete" | "get" | "post" | "put">) {
  const routes = new Map<string, any>();
  const app: Record<string, any> = {};
  for (const method of methods) {
    app[method] = vi.fn((route: string, handler: any) => {
      routes.set(`${method.toUpperCase()} ${route}`, handler);
    });
  }
  return { app, routes };
}

function makeContext(options: {
  body?: unknown;
  headers?: Record<string, string>;
  params?: Record<string, string>;
  query?: Record<string, string>;
  userId?: string | null;
}) {
  const headers = options.headers ?? {};
  const params = options.params ?? {};
  const query = options.query ?? {};
  const raw = new Request("https://example.test/v1/resource", { headers });
  return {
    get: (key: string) => (key === "userId" ? (options.userId ?? "42") : null),
    json: (body: unknown, status = 200) => ({ body, status }),
    req: {
      header: (name: string) => headers[name.toLowerCase()],
      json: async () => options.body,
      param: (name: string) => params[name],
      query: (name: string) => query[name],
      raw,
    },
    set: vi.fn(),
  };
}

function createSqlMock(
  respond: (text: string, params: unknown[]) => unknown[] = () => []
) {
  const calls: Array<{ params: unknown[]; text: string }> = [];
  const sql = (strings: TemplateStringsArray, ...params: unknown[]) => {
    const text = strings.join("?");
    calls.push({ params, text });
    return Promise.resolve(respond(text, params));
  };
  return { calls, sql };
}

describe("[BUG-L24] devices.ts — session JWT obligatoire", () => {
  const configStubs = (
    overrides: Record<string, unknown> = {}
  ): Record<string, unknown> => ({
    blacklistDeviceRecord: vi.fn(async () => {}),
    clientIp: () => "203.0.113.5",
    extractToken: (req: Request) => {
      const auth = req.headers.get("Authorization") || "";
      return auth.startsWith("Bearer ") ? auth.slice(7) : null;
    },
    getDb: () => createSqlMock().sql,
    hashSessionToken: async (token: string) => `h-${token}`,
    parseUserAgent: () => ({
      device_model: "",
      device_name: "Desktop",
      device_version: "",
      os: "linux",
    }),
    readTokenJti: () => null,
    revokeAllUserSessions: vi.fn(async () => {}),
    tokenFingerprintLabel: (hash: string) => `sha256:${hash}`,
    ...overrides,
  });

  it("refuse une authentification par clé API (403) sans toucher la base", async () => {
    const sqlMock = createSqlMock();
    const { registerDeviceRoutes } = loadIsolated("devices.ts", {
      "./auth-login-security.ts": { classifyClientIp: () => ({ ip: "Local" }) },
      "./config.ts": configStubs({ getDb: () => sqlMock.sql }),
    });
    const { app, routes } = captureApp(["delete", "get", "put"]);
    registerDeviceRoutes(app);

    const response = await routes.get("GET /v1/devices")(
      makeContext({ headers: { "x-api-key": "mai-cle-api" } })
    );
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/session/i);
    expect(sqlMock.calls).toHaveLength(0);
  });

  it("refuse un JWT sans jti (révocation par appareil impossible)", async () => {
    const { registerDeviceRoutes } = loadIsolated("devices.ts", {
      "./auth-login-security.ts": { classifyClientIp: () => ({ ip: "Local" }) },
      "./config.ts": configStubs(),
    });
    const { app, routes } = captureApp(["delete", "get", "put"]);
    registerDeviceRoutes(app);

    const response = await routes.get("GET /v1/devices")(
      makeContext({ headers: { authorization: "Bearer a.b.c" } })
    );
    expect(response.status).toBe(403);
    expect(response.body.error).toMatch(/jti/i);
  });

  it("DELETE /v1/devices/others révoque les autres et conserve la session courante", async () => {
    const blacklistDeviceRecord = vi.fn(async () => {});
    const sqlMock = createSqlMock((text) => {
      if (text.includes("SELECT id, token, token_hash, token_jti")) {
        return [
          {
            id: 2,
            token: null,
            token_hash: "sha256:other",
            token_jti: "jti-other",
          },
        ];
      }
      return [];
    });
    const { registerDeviceRoutes } = loadIsolated("devices.ts", {
      "./auth-login-security.ts": { classifyClientIp: () => ({ ip: "Local" }) },
      "./config.ts": configStubs({
        blacklistDeviceRecord,
        getDb: () => sqlMock.sql,
        readTokenJti: () => "jti-current",
      }),
    });
    const { app, routes } = captureApp(["delete", "get", "put"]);
    registerDeviceRoutes(app);

    const response = await routes.get("DELETE /v1/devices/others")(
      makeContext({ headers: { authorization: "Bearer a.b.c" } })
    );
    expect(response.status).toBe(200);
    expect(blacklistDeviceRecord).toHaveBeenCalledWith(
      "sha256:other",
      "jti-other"
    );

    const deleteCall = sqlMock.calls.find((call) =>
      call.text.includes("DELETE FROM connected_devices")
    );
    expect(deleteCall).toBeDefined();
    // La comparaison doit traiter NULL comme une valeur, jamais `<> NULL`.
    expect(deleteCall?.text).toContain("IS DISTINCT FROM");
    expect(deleteCall?.text).not.toContain("<>");
    // La session courante est explicitement préservée par son empreinte.
    expect(deleteCall?.params).toContain("sha256:h-a.b.c");
    expect(deleteCall?.params).toContain("jti-current");
  });
});

describe("[BUG-L25] projects.ts — validation, UUID et statistiques réelles", () => {
  function loadProjects() {
    const sqlMock = createSqlMock();
    const { registerProjectRoutes } = loadIsolated("projects.ts", {
      "./config.ts": { getDb: () => sqlMock.sql },
    });
    const { app, routes } = captureApp(["delete", "get", "post", "put"]);
    registerProjectRoutes(app);
    return { routes, sqlMock };
  }

  it("refuse isPublic non booléen et un nom trop long (400)", async () => {
    const { routes, sqlMock } = loadProjects();
    const handler = routes.get("POST /v1/projects");

    const badBoolean = await handler(
      makeContext({ body: { isPublic: "invalid", name: "Projet" } })
    );
    expect(badBoolean.status).toBe(400);
    expect(sqlMock.calls).toHaveLength(0);

    const badName = await handler(
      makeContext({ body: { name: "x".repeat(121) } })
    );
    expect(badName.status).toBe(400);
    expect(sqlMock.calls).toHaveLength(0);
  });

  it("génère un project_id au format UUID et transmet isPublic en booléen", async () => {
    const { routes, sqlMock } = loadProjects();
    const response = await routes.get("POST /v1/projects")(
      makeContext({ body: { isPublic: true, name: "Projet" } })
    );

    expect(response.status).toBe(200);
    expect(response.body.project_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    const insert = sqlMock.calls.find((call) =>
      call.text.includes("INSERT INTO mprojects_projects")
    );
    expect(insert?.params).toContain(response.body.project_id);
    expect(insert?.params).toContain(true);
    // Plus aucun `Math.random()` ni `substr` déprécié.
    expect(source("projects.ts")).not.toContain("Math.random");
    expect(source("projects.ts")).not.toContain(".substr(");
  });

  it("ne renvoie aucune statistique inventée sur /stats", async () => {
    const sqlMock = createSqlMock((text) =>
      text.includes("GREATEST(0, FLOOR(EXTRACT(EPOCH")
        ? [
            {
              age_days: 12,
              created_at: "2026-11-25T00:00:00.000Z",
              description: "Description",
              is_public: true,
              name: "Projet",
              project_id: "11111111-1111-4111-8111-111111111111",
              updated_at: "2026-12-01T00:00:00.000Z",
            },
          ]
        : []
    );
    const { registerProjectRoutes } = loadIsolated("projects.ts", {
      "./config.ts": { getDb: () => sqlMock.sql },
    });
    const { app, routes } = captureApp(["delete", "get", "post", "put"]);
    registerProjectRoutes(app);

    const response = await routes.get("GET /v1/projects/:id/stats")(
      makeContext({ params: { id: "11111111-1111-4111-8111-111111111111" } })
    );
    expect(response.status).toBe(200);
    expect(response.body.age_days).toBe(12);
    expect(response.body).not.toHaveProperty("requests_count");
    expect(response.body).not.toHaveProperty("uptime_percentage");
    expect(response.body).not.toHaveProperty("active_deployments");
    expect(source("projects.ts")).not.toContain("99.98");
  });
});

describe("[BUG-L26] storage.ts — identifiant de fichier validé avant le cast SQL", () => {
  function loadStorage(): Record<string, any> {
    const sqlMock = createSqlMock();
    const mod = loadIsolated("storage.ts", {
      "./api-errors.ts": { internalServerErrorJson: vi.fn() },
      "./config.ts": {
        extractToken: () => "session-token",
        getDb: () => sqlMock.sql,
        getTierMediaUploadLimitBytes: () => 0,
        getTierStorageLimitBytes: () => 0,
        verifyToken: async () => ({ sub: "42" }),
      },
      "./upload-policy.ts": {
        decidePublicUpload: vi.fn(),
        extensionForMimeType: vi.fn(),
      },
    });
    return { ...mod, sqlMock };
  }

  it("rejette un identifiant non UUID et accepte un UUID standard", () => {
    const { isCloudFileId } = loadStorage();
    expect(isCloudFileId("not-a-uuid")).toBe(false);
    expect(isCloudFileId("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isCloudFileId("11111111-1111-4111-8111-11111111111Z")).toBe(false);
    expect(isCloudFileId(undefined)).toBe(false);
  });

  it("DELETE /cloud/files/not-a-uuid répond 400 sans requête SQL", async () => {
    const { registerStorageRoutes, sqlMock } = loadStorage();
    const { app, routes } = captureApp(["delete", "get", "post"]);
    registerStorageRoutes(app);

    const response = await routes.get("DELETE /cloud/files/:id")(
      makeContext({ params: { id: "not-a-uuid" } })
    );
    expect(response.status).toBe(400);
    expect(response.body.error).toContain("invalide");
    expect(sqlMock.calls).toHaveLength(0);
  });
});

describe("[BUG-L27] realtime.ts — reprise Last-Event-ID", () => {
  async function runStream(headers: Record<string, string> = {}) {
    const sqlMock = createSqlMock((text) =>
      text.includes("COALESCE(MAX(id)") ? [{ max_id: 7 }] : []
    );
    let streamCallback: any = null;

    const { registerRealtimeRoutes } = loadIsolated("realtime.ts", {
      "./config.ts": {
        extractToken: (req: Request) => {
          const auth = req.headers.get("Authorization") || "";
          return auth.startsWith("Bearer ") ? auth.slice(7) : null;
        },
        getDb: () => sqlMock.sql,
        getJwtSecret: () => new Uint8Array(32),
        initSQLite: async () => {},
        rateLimitShared: async () => true,
        sqlite: { execute: async () => ({ rows: [] }) },
        verifyToken: async () => ({ sub: "42" }),
      },
      "./vibe-common.ts": {
        createRegisterMulti:
          (app: any) => (method: string, paths: string[], handler: any) => {
            for (const route of paths) app[method](route, handler);
          },
      },
      "npm:hono/streaming": {
        streamSSE: (_c: any, callback: (sse: any) => Promise<void>) => {
          streamCallback = callback;
          return { streaming: true };
        },
      },
      "npm:jose": { SignJWT: class {}, jwtVerify: vi.fn() },
    });

    const app: Record<string, any> = {};
    const streamHandler = vi.fn();
    for (const method of ["get", "post", "delete", "patch", "put"]) {
      app[method] = vi.fn((route: string, handler: any) => {
        if (route.endsWith("/v1/realtime/stream")) streamHandler(handler);
      });
    }
    registerRealtimeRoutes(app);

    const response = await streamHandler.mock.calls[0][0](
      makeContext({
        headers: { authorization: "Bearer session-jwt", ...headers },
      })
    );
    expect(response).toEqual({ streaming: true });

    let sleeps = 0;
    const sse = {
      onAbort: vi.fn(),
      sleep: async () => {
        sleeps += 1;
        if (sleeps >= 2) throw new Error("stop-stream");
      },
      writeSSE: vi.fn(async () => {}),
    };
    await expect(streamCallback(sse)).rejects.toThrow("stop-stream");
    return sqlMock.calls;
  }

  it("valide strictement l'en-tête Last-Event-ID", () => {
    const { parseLastEventId } = loadIsolated("realtime.ts", {
      "./config.ts": {},
      "./vibe-common.ts": {},
      "npm:hono/streaming": {},
      "npm:jose": {},
    });
    expect(parseLastEventId("42")).toBe(42);
    expect(parseLastEventId(" 7 ")).toBe(7);
    expect(parseLastEventId("0")).toBeNull();
    expect(parseLastEventId("-1")).toBeNull();
    expect(parseLastEventId("abc")).toBeNull();
    expect(parseLastEventId("")).toBeNull();
    expect(parseLastEventId(undefined)).toBeNull();
  });

  it("sans Last-Event-ID, repart du MAX(id) courant et ne rejoue rien", async () => {
    const calls = await runStream();
    const cursorCall = calls.find((call) =>
      call.text.includes("COALESCE(MAX(id)")
    );
    expect(cursorCall).toBeDefined();
    expect(cursorCall?.text).toContain("user_id");
    expect(cursorCall?.params).toContain(42);

    const eventsCall = calls.find((call) =>
      call.text.includes("SELECT id, type, payload FROM realtime_events")
    );
    expect(eventsCall).toBeDefined();
    expect(eventsCall?.text).toContain("id > ?");
    expect(eventsCall?.params[0]).toBe(42);
    expect(eventsCall?.params[1]).toBe(7);
  });

  it("avec Last-Event-ID: 42, ne livre que les événements id > 42", async () => {
    const calls = await runStream({ "last-event-id": "42" });
    expect(calls.some((call) => call.text.includes("COALESCE(MAX(id)"))).toBe(
      false
    );
    const eventsCall = calls.find((call) =>
      call.text.includes("SELECT id, type, payload FROM realtime_events")
    );
    expect(eventsCall?.params[0]).toBe(42);
    expect(eventsCall?.params[1]).toBe(42);
  });
});
