import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  doitAppliquerGardeCsrfProxy,
  estPrefixeApiAutonome,
} from "@/lib/security/proxy-policy";

const ROOT = process.cwd();
const readRepo = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("Optimisations Fluid CPU Vercel", () => {
  it("active supportsCancellation uniquement sur les routes streaming/longues avec propagation du signal (plafond Hobby ≤ 12)", () => {
    const config = JSON.parse(readRepo("vercel.json")) as {
      fluid?: boolean;
      functions?: Record<string, { supportsCancellation?: boolean }>;
    };
    expect(config.fluid).toBe(true);
    const expectedStreamingRoutes = [
      "app/(chat)/api/agent/route.ts",
      "app/(chat)/api/chat/route.ts",
      "app/(chat)/api/deep-research/[id]/stream/route.ts",
      "app/(chat)/api/mai-search/summary/route.ts",
      "app/(chat)/api/site/assistant/route.ts",
      "app/(chat)/api/vibe/[...path]/route.ts",
      "app/api/code/remote/runs/[id]/stream/route.ts",
    ];
    expect(Object.keys(config.functions ?? {}).sort()).toEqual(
      [...expectedStreamingRoutes].sort()
    );
    for (const routePath of expectedStreamingRoutes) {
      expect(
        config.functions?.[routePath]?.supportsCancellation,
        routePath
      ).toBe(true);
    }
  });

  it("n'exporte plus de maxDuration divergents qui fragmentent les fonctions serverless Hobby", () => {
    const walkRoutes = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...walkRoutes(full));
        } else if (entry.name === "route.ts" || entry.name === "route.tsx") {
          results.push(full);
        }
      }
      return results;
    };

    const offending = walkRoutes(path.join(ROOT, "app")).filter((file) =>
      /export\s+const\s+maxDuration\s*=/.test(fs.readFileSync(file, "utf8"))
    );
    expect(offending).toEqual([]);
  });

  it("exclut les dossiers précompilés (music, quizzly/curriculum, content) des traces Vercel", () => {
    const nextConfig = readRepo("next.config.ts");
    const globalExcludesBlock =
      nextConfig.match(/"\/\*":\s*\[[\s\S]*?\.\.\.\(isCloudflareTarget/)?.[0] ??
      "";
    expect(globalExcludesBlock).toContain('"./public/music/**"');
    expect(globalExcludesBlock).toContain('"./lib/quizzly/curriculum/**"');
    expect(globalExcludesBlock).toContain('"./lib/content/**"');
  });

  it("propage request.signal sur Chat et Vibe, utilise after() et mémoïse le schéma Zod Chat par forfait", async () => {
    const chatRoute = readRepo("app/(chat)/api/chat/route.ts");
    expect(chatRoute).toContain("requestSignal: request.signal");
    expect(chatRoute).toContain("after(");

    const chatStream = readRepo("lib/chat/stream.ts");
    expect(chatStream).toContain("requestSignal");
    expect(chatStream).toContain("after(");

    const vibeRoute = readRepo("app/(chat)/api/vibe/[...path]/route.ts");
    expect(vibeRoute).toContain("signal: request.signal");

    const notificationsRoute = readRepo(
      "app/(chat)/api/notifications/route.ts"
    );
    expect(notificationsRoute).toContain("after(");

    const { buildPostRequestBodySchema } = await import(
      "@/app/(chat)/api/chat/schema"
    );
    expect(buildPostRequestBodySchema("free")).toBe(
      buildPostRequestBodySchema("gratuit")
    );
    expect(buildPostRequestBodySchema("pro")).toBe(
      buildPostRequestBodySchema("Pro")
    );
    expect(buildPostRequestBodySchema("free")).not.toBe(
      buildPostRequestBodySchema("pro")
    );
  });

  it("propage l'annulation client, vérifie une empreinte légère Deep Research et unifie la boucle SSE Vibe", () => {
    const deepResearch = readRepo(
      "app/(chat)/api/deep-research/[id]/stream/route.ts"
    );
    expect(deepResearch).toContain("POLL_DELAYS_MS");
    expect(deepResearch).toContain("sleepWithAbort");
    expect(deepResearch).toContain("getDeepResearchJobChangeStamp");
    expect(deepResearch).toContain("cancel()");
    expect(deepResearch).not.toContain("setTimeout(resolve, 800)");

    const deepResearchCard = readRepo(
      "components/research/deep-research-chat-card.tsx"
    );
    expect(deepResearchCard).toContain("sseConnected");

    const vibeRealtime = readRepo("lib/vibe/server/api/backend/realtime.ts");
    expect(vibeRealtime).toContain("sleepInterruptible");
    expect(vibeRealtime).toContain("SELECT vibe_realtime_poll(");

    const summary = readRepo("app/(chat)/api/mai-search/summary/route.ts");
    expect(summary).toContain("streamOptions.abortSignal = streamAbort.signal");
    expect(summary).toContain("cancel()");

    const assistant = readRepo("app/(chat)/api/site/assistant/route.ts");
    expect(assistant).toContain("Promise.all([");
    expect(assistant).toContain("cancel()");

    const remoteStream = readRepo(
      "app/api/code/remote/runs/[id]/stream/route.ts"
    );
    expect(remoteStream).toContain("executionDeviceId: chat.executionDeviceId");
    expect(remoteStream).toContain("executionTarget: chat.executionTarget");
  });

  it("met en cache en mémoire les README lus par lib/site/models.ts", async () => {
    vi.resetModules();
    const readSpy = vi.spyOn(fs, "readFileSync");
    const existsSpy = vi.spyOn(fs, "existsSync");
    try {
      const modelsMod = await import("@/lib/site/models");
      const first = modelsMod.getModels();
      const readsAfterFirst = readSpy.mock.calls.length;
      const existsAfterFirst = existsSpy.mock.calls.length;

      const second = modelsMod.getModels();
      expect(second).toBe(first);
      expect(readSpy.mock.calls.length).toBe(readsAfterFirst);
      expect(existsSpy.mock.calls.length).toBe(existsAfterFirst);

      if (first[0]) {
        modelsMod.getModelById(first[0].id);
        expect(readSpy.mock.calls.length).toBe(readsAfterFirst);
      }
    } finally {
      readSpy.mockRestore();
      existsSpy.mockRestore();
    }
  });

  it("garde /api/site/news/ public en lecture mais protégé par CSRF sur les mutations", () => {
    expect(
      estPrefixeApiAutonome("/api/site/news/introducing-mai-3/comments")
    ).toBe(true);
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "GET",
        normalizedPath: "/api/site/news/introducing-mai-3/comments",
      })
    ).toBe(false);
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "POST",
        normalizedPath: "/api/site/news/introducing-mai-3/comments",
      })
    ).toBe(true);
    expect(
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization: false,
        hasSessionCookie: true,
        method: "DELETE",
        normalizedPath: "/api/site/news/introducing-mai-3/comments/abc",
      })
    ).toBe(true);
  });

  it("n'utilise pas de prop headers invalide sur la page article statique", () => {
    const page = readRepo("app/(site)/site/news/[slug]/page.tsx");
    expect(page).not.toContain("headers: Promise<Headers>");
  });
});
