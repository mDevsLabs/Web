import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { estCheminStatiquePublic } from "@/lib/security/proxy-policy";
import {
  registerLocalVibeTicket,
  verifyToken,
} from "@/lib/vibe/server/api/backend/config";

const ROOT = process.cwd();
const readRepo = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Déport Fluid CPU → PostgreSQL & CDN — contrats structurels", () => {
  it("versionne la migration 0159, son entrée de journal et les gardes check-db-schema", () => {
    const sql = readRepo("lib/db/migrations/0159_fluid_cpu_db_offload.sql");
    const journal = JSON.parse(
      readRepo("lib/db/migrations/meta/_journal.json")
    ) as { entries: Array<{ tag: string; when: number }> };
    const schemaCheck = readRepo("scripts/check-db-schema.mjs");

    expect(sql).toContain("vibe_for_you_feed");
    expect(sql).toContain("vibe_trending_hashtags");
    expect(sql).toContain("vibe_realtime_poll");
    expect(sql).toContain("replicate_vibe_notifications_set");
    expect(sql).toContain("get_user_usage_stats_json");
    expect(sql).toContain('"estimatedTokens"');
    expect(sql).toContain('"QuizzlyCurriculumChapter"');
    expect(sql).toContain('"QuizzlyCurriculumQuiz"');
    expect(sql).toContain("pg_trgm");
    expect(sql).toContain("pgcrypto");

    const entryIndex = journal.entries.findIndex(
      (item) => item.tag === "0159_fluid_cpu_db_offload"
    );
    expect(entryIndex).toBeGreaterThan(0);
    // Ordre strictement croissant des watermarks `when`.
    for (let i = 1; i < journal.entries.length; i += 1) {
      expect(journal.entries[i]!.when).toBeGreaterThan(
        journal.entries[i - 1]!.when
      );
    }

    expect(schemaCheck).toContain("QuizzlyCurriculumChapter");
    expect(schemaCheck).toContain("QuizzlyCurriculumQuiz");
    expect(schemaCheck).toContain("estimatedTokens");
  });

  it("supprime le traçage des 121 Mo de MP3 des bundles serverless et précompile le manifeste Music", () => {
    const nextConfig = readRepo("next.config.ts");
    expect(nextConfig).not.toContain('"/api/music/**": ["./public/music/**"]');
    expect(nextConfig).not.toContain('"/api/search/**": ["./public/music/**"]');
    expect(nextConfig).not.toContain('"/music/**": ["./public/music/**"]');
    expect(
      existsSync(path.join(ROOT, "lib/music/local-catalog.generated.json"))
    ).toBe(true);
    expect(estCheminStatiquePublic("/music/covers/bankroll.jpg")).toBe(true);
  });

  it("isole les pages /site dans app/(site)/site hors du layout dynamique app/(chat)", () => {
    expect(existsSync(path.join(ROOT, "app/(site)/site/layout.tsx"))).toBe(
      true
    );
    expect(existsSync(path.join(ROOT, "app/(site)/site/page.tsx"))).toBe(true);
    expect(existsSync(path.join(ROOT, "app/(chat)/site/layout.tsx"))).toBe(
      false
    );
    // Les actions serveur restent à leur chemin canonique pour compatibilité.
    expect(
      existsSync(path.join(ROOT, "app/(chat)/site/actions/admin-users.ts"))
    ).toBe(true);
  });

  it("active Fluid Compute et supportsCancellation uniquement sur les routes de streaming dans la limite Hobby (≤ 12 fonctions)", () => {
    const config = JSON.parse(readRepo("vercel.json")) as {
      fluid?: boolean;
      functions?: Record<string, { supportsCancellation?: boolean }>;
    };
    expect(config.fluid).toBe(true);
    const fnEntries = Object.keys(config.functions ?? {});
    expect(fnEntries.length).toBeLessThanOrEqual(8);
    expect(
      config.functions?.["app/(chat)/api/chat/route.ts"]?.supportsCancellation
    ).toBe(true);
    expect(
      config.functions?.["app/(chat)/api/vibe/[...path]/route.ts"]
        ?.supportsCancellation
    ).toBe(true);
    // Les routes courtes/mutantes sans propagation de signal ne fragmentent
    // plus les bundles serverless Vercel.
    expect(
      config.functions?.["app/(chat)/api/recherche/route.ts"]
    ).toBeUndefined();
    expect(config.functions?.["app/(chat)/api/stats/route.ts"]).toBeUndefined();
    expect(
      config.functions?.["app/(chat)/api/notifications/route.ts"]
    ).toBeUndefined();
  });
});

describe("Ticket interne Vibe intra-processus — 0 SQL et anti-falsification", () => {
  it("valide un ticket émis en mémoire sans toucher JWT ni PostgreSQL", async () => {
    const ticket = registerLocalVibeTicket(
      { sub: "77", tier: "Pro", username: "bob" },
      60
    );
    expect(ticket.startsWith("local_vibe_")).toBe(true);

    const payload = await verifyToken(ticket);
    expect(payload.sub).toBe("77");
    expect(payload.tier).toBe("Pro");
    expect(payload.username).toBe("bob");
  });

  it("refuse un ticket local_vibe_ forgé absent du registre en mémoire", async () => {
    await expect(
      verifyToken("local_vibe_deadbeef000000000000000000000000")
    ).rejects.toThrow("Token Vibe invalide.");
  });
});

describe("Proxy allégé — CSP statique sur /api/* et zéro fetch externe sur chemin chaud", () => {
  const savedEnv = { ...process.env };
  const fetchSpy = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchSpy);
    fetchSpy.mockReset();
    delete process.env.EDGE_CONFIG;
    delete process.env.GLOBAL_CONFIG;
    delete process.env.REDIS_URL;
    process.env.MAINTENANCE_ENABLED = "false";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...savedEnv };
  });

  it("applique une CSP minimale sans nonce sur /api/*, un nonce hors Vercel et une CSP SRI statique sur /site en prod Vercel", async () => {
    const { proxy } = await import("@/proxy");

    const apiRes = await proxy(
      new NextRequest("https://example.com/api/health")
    );
    expect(apiRes.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );

    delete process.env.VERCEL;
    const pageRes = await proxy(new NextRequest("https://example.com/site"));
    const pageCsp = pageRes.headers.get("Content-Security-Policy") ?? "";
    expect(pageCsp).toContain("'nonce-");
    expect(fetchSpy).not.toHaveBeenCalled();

    process.env.VERCEL = "1";
    const vercelSiteRes = await proxy(
      new NextRequest("https://example.com/site")
    );
    const vercelSiteCsp =
      vercelSiteRes.headers.get("Content-Security-Policy") ?? "";
    // Seule la directive `script-src` exclut `'unsafe-inline'` (`style-src` le
    // conserve volontairement pour les styles inline de Next et Tailwind).
    const scriptSrc = vercelSiteCsp
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("script-src "));
    expect(vercelSiteCsp).not.toContain("'nonce-");
    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).toContain("script-src 'self'");
  });
});
