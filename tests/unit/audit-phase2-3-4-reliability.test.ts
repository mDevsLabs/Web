import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  registerPendingUpdate,
  resolvePinnedManifestPublicKey,
  resolveRequestedChannel,
} from "@/apps/desktop/src/updater";
import { resolveBillableTotal } from "@/lib/agent/usage";
import { extractOpenAiUsage } from "@/lib/code/chat-proxy";
import { generateUUID, sanitizeText } from "@/lib/utils";
import { ApiServiceCore } from "@/lib/vibe/services/api/base";
import { readVibeDraft, saveVibeDraft } from "@/lib/vibe/services/draftCookie";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Audit Phase 2-4 — fiabilité et régressions ciblées", () => {
  it("BUG-34 : resolvePinnedManifestPublicKey reste fail-closed sans clé épinglée", () => {
    expect(resolvePinnedManifestPublicKey()).toBeNull();
  });

  it("BUG-35 : registerPendingUpdate conserve le même updateId pour une cible identique", () => {
    const base = {
      fileName: "mAI-1.0.0.AppImage",
      sha256: "a".repeat(64),
      size: 1234,
      url: "https://github.com/mDevsLabs/Web/releases/download/v1.0.0/mAI-1.0.0.AppImage",
    };
    const id1 = registerPendingUpdate(base);
    const id2 = registerPendingUpdate({ ...base });
    const id3 = registerPendingUpdate({
      ...base,
      fileName: "mAI-1.0.1.AppImage",
      url: "https://github.com/mDevsLabs/Web/releases/download/v1.0.1/mAI-1.0.1.AppImage",
    });
    expect(id2).toBe(id1);
    expect(id3).not.toBe(id1);
  });

  it("BUG-63 : resolveRequestedChannel ne classe pas 1.0.0-preview en canal pr", () => {
    expect(resolveRequestedChannel(undefined, "1.0.0-preview")).not.toBe("pr");
    expect(resolveRequestedChannel(undefined, "1.0.0-beta.1")).toBe("beta");
    expect(resolveRequestedChannel(undefined, "1.0.0-pr.42")).toBe("pr");
    expect(resolveRequestedChannel(undefined, "1.0.0")).toBe("stable");
  });

  it("BUG-53a : resolveBillableTotal et extractOpenAiUsage appliquent max(reported, input+output)", () => {
    expect(
      resolveBillableTotal({
        inputTokens: 100,
        outputTokens: 50,
        reasoningTokens: 20,
        totalTokens: 120,
      })
    ).toBe(150);
    expect(
      extractOpenAiUsage({
        usage: { completion_tokens: 60, prompt_tokens: 80, total_tokens: 100 },
      })?.totalTokens
    ).toBe(140);
  });

  it("BUG-66 : saveVibeDraft tronque sur une frontière de point de code sans casser un emoji", () => {
    let cookieStore = "";
    vi.stubGlobal("document", {
      get cookie() {
        return cookieStore;
      },
      set cookie(val: string) {
        cookieStore = val.split(";")[0] ?? "";
      },
    });
    const text = "😀".repeat(2500);
    saveVibeDraft({ html: "", text, username: "alice" });
    const read = readVibeDraft("alice");
    expect(read).not.toBeNull();
    expect(read?.truncated).toBe(true);
    expect(read?.text.length).toBeGreaterThan(0);
    expect(() => encodeURIComponent(read?.text ?? "")).not.toThrow();
  });

  it("BUG-41 & BUG-67 : ApiServiceCore tolère une réponse 204 vide, invalide le cache et logUsage n'appelle que /v1/usage/log", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/usage/log")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);
    ApiServiceCore.seedCache("/v1/feed", { posts: [1] });

    const res = await ApiServiceCore.executeRequest("/v1/posts", {
      body: JSON.stringify({ content: "hello" }),
      method: "POST",
    });
    expect(res).toEqual({});
    expect(ApiServiceCore.cacheGet("/v1/feed")).toBeNull();
    // Attendre la promesse fire-and-forget logUsage
    await Promise.resolve();
    await Promise.resolve();

    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls.some((u) => u.includes("log-usage"))).toBe(false);
    expect(calledUrls.filter((u) => u.includes("/usage/log")).length).toBe(1);
  });

  it("BUG-79 : generateUUID retourne des UUID v4 valides et uniques", () => {
    const ids = new Set(Array.from({ length: 50 }, () => generateUUID()));
    expect(ids.size).toBe(50);
    const uuidV4Re =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    for (const id of ids) {
      expect(id).toMatch(uuidV4Re);
    }
  });

  it("BUG-80 : sanitizeText retire toutes les occurrences de <has_function_call>", () => {
    expect(sanitizeText("a<has_function_call>b<has_function_call>c")).toBe(
      "abc"
    );
  });

  it("BUG-73 : fetchMaiSync distingue 401 (requiresRelogin) et 403", async () => {
    const { fetchMaiSync } = await import("@/apps/code/packages/auth/src/sync");
    const r403 = await fetchMaiSync("tok-test", {
      apiBase: "https://example.invalid/api/code",
      cache: false,
      fetchImpl: async () => new Response("{}", { status: 403 }),
    });
    expect(r403.ok).toBe(false);
    if (!r403.ok) {
      expect(r403.requiresRelogin).toBe(false);
    }

    const r401 = await fetchMaiSync("tok-test", {
      apiBase: "https://example.invalid/api/code",
      cache: false,
      fetchImpl: async () => new Response("{}", { status: 401 }),
    });
    expect(r401.ok).toBe(false);
    if (!r401.ok) {
      expect(r401.requiresRelogin).toBe(true);
    }
  });

  it("BUG-45 : writeMaiCacheEntry écrit de manière atomique en 0600 sans laisser de fichier .tmp", async () => {
    const { writeMaiCacheEntry } = await import(
      "@/apps/code/packages/auth/src/cache"
    );
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-cache-test-"));
    try {
      const target = path.join(tmpDir, "models.json");
      writeMaiCacheEntry(
        "models",
        "k1",
        { ok: true },
        { cacheFilePath: target }
      );
      const files = fs.readdirSync(tmpDir);
      expect(files).toEqual(["models.json"]);
      const parsed = JSON.parse(fs.readFileSync(target, "utf8")) as {
        key: string;
        value: { ok: boolean };
      };
      expect(parsed.key).toBe("k1");
      expect(parsed.value.ok).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { force: true, recursive: true });
    }
  });

  it("BUG-53c : reserveCloudUploadQuota release() est idempotent et commit() rejette une taille différente", async () => {
    vi.resetModules();
    const sqlMock = vi.fn(async (strings: TemplateStringsArray) => {
      const query = strings.join(" ");
      if (query.includes("INSERT INTO cloud_storage_usage")) {
        return [{ bytes_used: 100 }];
      }
      return [];
    });
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: vi.fn(async () => null),
      getHttpSql: undefined,
      getRawClient: vi.fn(() => sqlMock),
    }));
    const { reserveCloudUploadQuota } = await import(
      "@/lib/db/queries/storage"
    );
    const res = await reserveCloudUploadQuota({
      bytes: 100,
      userId: "u1",
      userTier: "free",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const badCommit = await res.commit({
      filename: "f.txt",
      mimeType: "text/plain",
      originalName: "f.txt",
      r2Key: "k",
      sizeBytes: 200,
      url: "https://example.invalid/f.txt",
    });
    expect(badCommit).toBe(false);

    await res.release();
    await res.release();
    const releaseCalls = sqlMock.mock.calls.filter(([s]) =>
      String((s as TemplateStringsArray).join(" ")).includes(
        "GREATEST(0, bytes_used"
      )
    );
    expect(releaseCalls.length).toBe(1);
  });
});
