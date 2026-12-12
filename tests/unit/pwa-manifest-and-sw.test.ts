import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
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
    expect(swSource).toContain('pathname === "/blackline/assets/blackline.js"');
    expect(swSource).toContain("caches.match(OFFLINE_URL)");
    expect(swSource).toContain("SKIP_WAITING");
  });
});
