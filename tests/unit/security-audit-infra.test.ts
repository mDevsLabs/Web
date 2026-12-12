import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import http from "node:http";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// ── Reproduction F-16 : QStash route absolue + HTTP prod ─────────────────────
describe("Reproduction F-16 — QStash cible relative et HTTPS strict", () => {
  const ORIGINAL_ENV = { ...process.env };
  const publishJsonMock = vi.fn(async () => ({ messageId: "msg_1" }));

  beforeEach(() => {
    vi.resetModules();
    publishJsonMock.mockClear();
    process.env = {
      ...ORIGINAL_ENV,
      APP_URL: "https://mai.example.com",
      CRON_EVENT_DRIVEN: "on",
      CRON_SECRET: "secret-cron-xyz",
      QSTASH_TOKEN: "qstash-token",
    };
    vi.doMock("@upstash/qstash", () => ({
      Client: vi.fn(function mockClient() {
        return { publishJSON: publishJsonMock };
      }),
    }));
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.restoreAllMocks();
  });

  it("rejette une cible absolue https://evil.example", async () => {
    const { planifierReveil, resetQstashClientForTests } = await import(
      "@/lib/cron/schedule"
    );
    resetQstashClientForTests();

    const res = await planifierReveil({
      echeance: new Date(Date.now() + 60_000),
      route: "https://evil.example/api/cron/planning",
    });

    expect(res.scheduled).toBe(false);
    expect(publishJsonMock).not.toHaveBeenCalled();
  });

  it("rejette APP_URL=http://prod.example", async () => {
    process.env.APP_URL = "http://prod.example";
    const { planifierReveil, resetQstashClientForTests } = await import(
      "@/lib/cron/schedule"
    );
    resetQstashClientForTests();

    const res = await planifierReveil({
      echeance: new Date(Date.now() + 60_000),
      route: "/api/cron/planning",
    });

    expect(res.scheduled).toBe(false);
    expect(publishJsonMock).not.toHaveBeenCalled();
  });

  it("n'envoie pas CRON_SECRET dans les headers si QSTASH_CURRENT_SIGNING_KEY est configurée", async () => {
    process.env.QSTASH_CURRENT_SIGNING_KEY = "sig_key_current";
    const { planifierReveil, resetQstashClientForTests } = await import(
      "@/lib/cron/schedule"
    );
    resetQstashClientForTests();

    const res = await planifierReveil({
      echeance: new Date(Date.now() + 60_000),
      route: "/api/cron/planning",
    });

    expect(res.scheduled).toBe(true);
    expect(publishJsonMock).toHaveBeenCalledWith(
      expect.not.objectContaining({
        headers: expect.objectContaining({
          Authorization: expect.stringContaining("secret-cron-xyz"),
        }),
      })
    );
  });
});

// ── Reproduction F-17 : Runner cron masque le corps de réponse ───────────────
describe("Reproduction F-17 — Masquage de la sortie de run-tick.mjs", () => {
  it("masque les jetons et emails retournés dans le corps HTTP du tick", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/api/app-version") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ version: "1.0.0" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          debug:
            "Bearer tok_super_secret sk-or-v1-0123456789abcdef user@test.fr",
        })
      );
    });

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const proc = await new Promise<{
        status: number | null;
        stderr: string;
        stdout: string;
      }>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [path.join(process.cwd(), "scripts/cron/run-tick.mjs"), "quizzly"],
          {
            env: {
              ...process.env,
              APP_URL: `http://127.0.0.1:${port}`,
              CRON_SECRET: "cron-test-secret",
            },
          }
        );
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d) => {
          stdout += d.toString();
        });
        child.stderr.on("data", (d) => {
          stderr += d.toString();
        });
        child.on("error", reject);
        child.on("close", (status) => resolve({ status, stderr, stdout }));
      });

      expect(proc.status).toBe(0);
      const output = `${proc.stdout}\n${proc.stderr}`;
      expect(output).not.toContain("tok_super_secret");
      expect(output).not.toContain("sk-or-v1-0123456789abcdef");
      expect(output).not.toContain("user@test.fr");
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

// ── Reproduction F-21 : Timeout global absolu contre slowloris ───────────────
describe("Reproduction F-21 — Timeout global absolu sur safeFetchText", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("interrompt une réponse HTTP goutte-à-goutte (slowloris) via safeFetchText au dépassement du timeout global", async () => {
    vi.resetModules();
    const { PassThrough } = await import("node:stream");

    let interval: ReturnType<typeof setInterval> | undefined;
    vi.doMock("node:https", () => ({
      request: (_opts: unknown, cb: (res: unknown) => void) => {
        const req = new EventEmitter() as EventEmitter & {
          destroy: (err?: Error) => void;
          end: () => void;
          setTimeout: (ms: number, fn: () => void) => void;
        };
        const res = new PassThrough() as InstanceType<typeof PassThrough> & {
          headers: Record<string, string>;
          statusCode: number;
        };
        res.statusCode = 200;
        res.headers = { "content-type": "application/json" };

        req.setTimeout = () => undefined;
        req.destroy = (err?: Error) => {
          if (interval) clearInterval(interval);
          res.destroy(err);
        };
        req.end = () => {
          queueMicrotask(() => {
            cb(res);
            res.write("{");
            interval = setInterval(() => {
              if (!res.destroyed) {
                res.write(" ");
              }
            }, 25);
          });
        };
        return req;
      },
    }));

    const { safeFetchText } = await import("@/lib/web/safe-fetch");
    const started = Date.now();
    const result = await Promise.race([
      safeFetchText("https://slow.example/mcp", {
        resolver: async () => ["93.184.216.34"],
        timeoutMs: 120,
      }),
      new Promise<{ ok: false; error: string }>((resolve) =>
        setTimeout(() => resolve({ error: "hung", ok: false }), 600)
      ),
    ]);
    if (interval) clearInterval(interval);
    const elapsed = Date.now() - started;

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).not.toBe("hung");
    }
    expect(elapsed).toBeLessThan(450);
  });

  it("readStreamCapped interrompt un flux goutte-à-goutte dès l'abort global", async () => {
    const { readStreamCapped } = await import("@/lib/web/safe-fetch");
    async function* slowStream() {
      for (let i = 0; i < 30; i += 1) {
        await new Promise((r) => setTimeout(r, 35));
        yield Buffer.from("a");
      }
    }
    let destroyed = false;
    const source = {
      destroy: () => {
        destroyed = true;
      },
      [Symbol.asyncIterator]: slowStream,
    } as unknown as AsyncIterable<unknown> & { destroy: () => void };

    const signal = AbortSignal.timeout(100);
    await expect(
      (readStreamCapped as any)(source, 1_000_000, signal)
    ).rejects.toThrow();
    expect(destroyed).toBe(true);
  });
});

// ── Reproduction F-23 : timingSafeCompare sans fuite de longueur ─────────────
describe("Reproduction F-23 — timingSafeCompare par empreinte fixe", () => {
  it("n'effectue pas de sortie anticipée sur bufA.length !== bufB.length", async () => {
    const fs = await import("node:fs");
    const timingSrc = fs.readFileSync(
      path.join(process.cwd(), "lib/security/timing.ts"),
      "utf8"
    );
    expect(timingSrc).not.toMatch(/bufA\.length\s*!==\s*bufB\.length/);
    expect(timingSrc).toMatch(/createHmac|createHash/);
  });
});

// ── Reproduction F-36 : Nettoyage tiers (web-capture, favicon, kroki) ────────
describe("Reproduction F-36 — Nettoyage URL tiers & garde Kroki", () => {
  it("retire credentials et tokens d'une URL transmise à web-capture / thum.io", async () => {
    const { redactUrlForThirdParty } = await import("@/lib/web/ssrf");
    const cleaned = redactUrlForThirdParty(
      "https://user:pass@site.com/page?token=abc&ok=1#secret=xyz"
    );
    expect(cleaned).not.toContain("user");
    expect(cleaned).not.toContain("pass");
    expect(cleaned).not.toContain("abc");
    expect(cleaned).not.toContain("xyz");
    expect(cleaned).toContain("site.com/page");
  });

  it("buildFaviconUrl n'envoie que l'origine (hostname) et refuse les entrées non domaine", async () => {
    const { buildFaviconUrl, buildFaviconUrlForDomain } = await import(
      "@/lib/search/favicon"
    );
    const url = buildFaviconUrl("https://user:pass@site.com/page?token=abc");
    expect(url).toBe("https://favicon.im/site.com");
    expect(url).not.toContain("user");
    expect(url).not.toContain("pass");
    expect(url).not.toContain("abc");

    expect(buildFaviconUrlForDomain("user:pass@site.com/page?token=abc")).toBe(
      ""
    );
    expect(buildFaviconUrl("javascript:alert(1)")).toBe("");
    expect(buildFaviconUrl("ftp://site.com/file")).toBe("");
  });

  it("diagram-card ne transmet pas PlantUML automatiquement à kroki.io sans consentement", async () => {
    const fs = await import("node:fs");
    const cardSrc = fs.readFileSync(
      path.join(process.cwd(), "components/chat/diagram-card.tsx"),
      "utf8"
    );
    // Doit contenir un mécanisme explicite d'autorisation / opt-in avant renderPlantUml
    expect(cardSrc).toMatch(
      /kroki.*opt|krokiConsent|authorizeKroki|krokiAuthorized/i
    );
  });
});
