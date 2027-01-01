import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { getChatHistoryPaginationKey } from "@/lib/chat/history-pagination";
import type { Chat } from "@/lib/db/schema";
import { estCheminStatiquePublic } from "@/lib/security/proxy-policy";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

describe("Lot B1 — Manifeste PWA hôte, exemptions proxy et garde-fous Service Worker", () => {
  it("génère un manifeste Web App valide avec des icônes existantes sur disque", () => {
    const data = manifest();
    expect(data.name).toBe("mAI Web");
    expect(data.short_name).toBe("mAI");
    expect(data.start_url).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.lang).toBe("fr");
    expect(Array.isArray(data.icons)).toBe(true);
    expect((data.icons ?? []).length).toBeGreaterThanOrEqual(2);

    for (const icon of data.icons ?? []) {
      expect(icon.src.startsWith("/")).toBe(true);
      const diskPath = path.join(ROOT, "public", icon.src.slice(1));
      expect(existsSync(diskPath)).toBe(true);
    }
  });

  it("exempte /sw.js, /manifest.webmanifest et /offline dans proxy-policy sans ouvrir /api/chat", () => {
    expect(estCheminStatiquePublic("/sw.js")).toBe(true);
    expect(estCheminStatiquePublic("/manifest.webmanifest")).toBe(true);
    expect(estCheminStatiquePublic("/offline")).toBe(true);
    expect(estCheminStatiquePublic("/api/chat")).toBe(false);
    expect(estCheminStatiquePublic("/chat/123")).toBe(false);
  });

  it("le service worker public/sw.js contourne strictement /api/*, SSE et ne cache jamais les réponses privées", () => {
    const swSource = readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(swSource).toContain('url.pathname.startsWith("/api/")');
    expect(swSource).toContain('accept.includes("text/event-stream")');
    expect(swSource).toContain('request.method !== "GET"');
    expect(swSource).toContain('pathname.startsWith("/_next/static/")');
    expect(swSource).toContain("caches.match(OFFLINE_URL)");
    expect(swSource).toContain("SKIP_WAITING");
    expect(swSource).not.toContain('"mai-static-v1"');
  });

  it("ne met jamais en cache les chunks /_next/static/ revalidables (mode dev) et accepte les chunks immuables (prod)", async () => {
    const swSource = readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    const listeners = new Map<string, (event: unknown) => void>();
    const storedUrls: string[] = [];

    const mockCache = {
      addAll: async () => undefined,
      match: async () => undefined,
      put: async (req: { url: string }) => {
        storedUrls.push(req.url);
      },
    };

    const createFetchResponse = (cacheControl: string) => ({
      clone() {
        return this;
      },
      headers: {
        get: (name: string) =>
          name.toLowerCase() === "cache-control" ? cacheControl : null,
      },
      ok: true,
      type: "basic",
    });

    let nextCacheControl = "no-cache, must-revalidate";

    const context = {
      Response,
      URL,
      caches: {
        delete: async () => true,
        keys: async () => [],
        match: async () => undefined,
        open: async () => mockCache,
      },
      fetch: async () => createFetchResponse(nextCacheControl),
      self: {
        addEventListener: (type: string, handler: (event: unknown) => void) => {
          listeners.set(type, handler);
        },
        clients: { claim: async () => undefined },
        location: { origin: "http://127.0.0.1:3000" },
        registration: { showNotification: async () => undefined },
        skipWaiting: () => undefined,
      },
    };

    vm.runInNewContext(swSource, context);
    const fetchHandler = listeners.get("fetch");
    expect(fetchHandler).toBeDefined();

    const dispatchFetch = async (url: string, cacheControl: string) => {
      nextCacheControl = cacheControl;
      let responded: Promise<unknown> | undefined;
      fetchHandler?.({
        request: {
          headers: { get: () => null },
          method: "GET",
          mode: "cors",
          url,
        },
        respondWith: (promise: Promise<unknown>) => {
          responded = promise;
        },
      });
      await responded;
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    await dispatchFetch(
      "http://127.0.0.1:3000/_next/static/chunks/components_chat_dev.js",
      "no-cache, must-revalidate"
    );
    expect(storedUrls).toHaveLength(0);

    await dispatchFetch("http://127.0.0.1:3000/icons/icon-192.png", "no-store");
    expect(storedUrls).toHaveLength(0);

    await dispatchFetch(
      "http://127.0.0.1:3000/_next/static/chunks/components_chat_prod.js",
      "public, max-age=31536000, immutable"
    );
    expect(storedUrls).toEqual([
      "http://127.0.0.1:3000/_next/static/chunks/components_chat_prod.js",
    ]);
  });

  it("désactive l'enregistrement du SW en dev et isole getChatHistoryPaginationKey hors de sidebar-history", () => {
    const pwaHostSource = readFileSync(
      path.join(ROOT, "components/common/pwa-host.tsx"),
      "utf8"
    );
    expect(pwaHostSource).toContain('process.env.NODE_ENV === "production"');
    expect(pwaHostSource).toContain("reg.unregister()");

    expect(
      readFileSync(path.join(ROOT, "hooks/use-active-chat.tsx"), "utf8")
    ).not.toContain("components/chat/sidebar-history");
    expect(
      readFileSync(path.join(ROOT, "lib/chat/optimistic-history.ts"), "utf8")
    ).not.toContain("components/chat/sidebar-history");
    expect(
      readFileSync(
        path.join(ROOT, "components/chat/sidebar-history-item.tsx"),
        "utf8"
      )
    ).not.toContain('from "./sidebar-history"');

    expect(getChatHistoryPaginationKey(0, null)).toBe("/api/history?limit=20");
    expect(
      getChatHistoryPaginationKey(1, {
        chats: [{ id: "chat-42" } as Chat],
        hasMore: true,
      })
    ).toBe("/api/history?ending_before=chat-42&limit=20");
    expect(
      getChatHistoryPaginationKey(1, {
        chats: [{ id: "chat-42" } as Chat],
        hasMore: false,
      })
    ).toBeNull();
  });
});
