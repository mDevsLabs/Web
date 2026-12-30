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
  it("active supportsCancellation sur les routes de streaming et d'exécution longue", () => {
    const config = JSON.parse(readRepo("vercel.json")) as {
      fluid?: boolean;
      functions?: Record<string, { supportsCancellation?: boolean }>;
    };
    expect(config.fluid).toBe(true);
    for (const routePath of [
      "app/(chat)/api/agent/route.ts",
      "app/(chat)/api/chat/[id]/stream/route.ts",
      "app/(chat)/api/chat/route.ts",
      "app/(chat)/api/deep-research/[id]/stream/route.ts",
      "app/(chat)/api/mai-search/summary/route.ts",
      "app/(chat)/api/site/assistant/route.ts",
      "app/api/code/remote/runs/[id]/stream/route.ts",
    ]) {
      expect(
        config.functions?.[routePath]?.supportsCancellation,
        routePath
      ).toBe(true);
    }
  });

  it("propage l'annulation client et utilise un repli progressif sur les flux SSE", () => {
    const deepResearch = readRepo(
      "app/(chat)/api/deep-research/[id]/stream/route.ts"
    );
    expect(deepResearch).toContain("POLL_DELAYS_MS");
    expect(deepResearch).toContain("sleepWithAbort");
    expect(deepResearch).toContain("cancel()");
    expect(deepResearch).not.toContain("setTimeout(resolve, 800)");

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
