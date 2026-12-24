import { describe, expect, it, vi } from "vitest";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";

const verifyGitHubSignatureMock = vi.fn((..._args: unknown[]) => false);
const verifyVercelSignatureMock = vi.fn((..._args: unknown[]) => false);

vi.mock("@/lib/connectors/webhooks/verify", () => ({
  verifyGitHubWebhookSignature: (...args: unknown[]) =>
    verifyGitHubSignatureMock(...args),
  verifyVercelWebhookSignature: (...args: unknown[]) =>
    verifyVercelSignatureMock(...args),
}));

const requireUserMock = vi.fn(async (..._args: unknown[]) => null as unknown);

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: (...args: unknown[]) => requireUserMock(...args),
}));

vi.mock("@/lib/ratelimit", () => ({
  checkKeyedRateLimit: vi.fn(async () => ({
    allowed: true,
    retryAfterSeconds: 0,
  })),
}));

/**
 * Construit un Request en flux chunked (sans en-tête Content-Length) et
 * comptabilise exactement le nombre de morceaux tirés avant annulation.
 */
function makeChunkedRequest(
  url: string,
  options: {
    chunkSize: number;
    chunkCount: number;
    headers?: Record<string, string>;
  }
): {
  request: Request;
  stats: { pulled: number; cancelled: boolean };
} {
  const stats = { cancelled: false, pulled: 0 };
  const chunk = new Uint8Array(options.chunkSize).fill(0x61); // 'a'
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      stats.cancelled = true;
    },
    pull(controller) {
      if (stats.pulled >= options.chunkCount) {
        controller.close();
        return;
      }
      stats.pulled += 1;
      controller.enqueue(chunk);
    },
  });

  const init: RequestInit & { duplex: "half" } = {
    body: stream,
    duplex: "half",
    headers: {
      "content-type": "application/json",
      ...options.headers,
    },
    method: "POST",
  };
  return {
    request: new Request(url, init),
    stats,
  };
}

describe("R-07 — Corps de requête bornés par famille (streaming chunked sans Content-Length)", () => {
  it("readBoundedJsonBody renvoie toujours 413 sur too_large même avec fallbackOnInvalidJson", async () => {
    const { request, stats } = makeChunkedRequest("http://localhost/api/test", {
      chunkCount: 20,
      chunkSize: 16 * 1024, // 320 Ko > 64 Ko
    });

    const outcome = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      { fallbackOnInvalidJson: {} }
    );

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.response.status).toBe(413);
      const body = await outcome.response.json();
      expect(body.code).toBe("payload_too_large");
    }
    expect(stats.cancelled).toBe(true);
    expect(stats.pulled).toBeLessThan(20);
  });

  it("famille 64 Ko (mai-search/vote) : rejette un flux chunked > 64 Ko en 413 sans tout lire et garde le contrat valide", async () => {
    const { POST } = await import("@/app/(chat)/api/mai-search/vote/route");

    const { request: oversized, stats } = makeChunkedRequest(
      "http://localhost/api/mai-search/vote",
      { chunkCount: 30, chunkSize: 16 * 1024 }
    );
    const res413 = await POST(oversized);
    expect(res413.status).toBe(413);
    expect((await res413.json()).code).toBe("payload_too_large");
    expect(stats.cancelled).toBe(true);
    expect(stats.pulled).toBeLessThan(30);

    const validRes = await POST(
      new Request("http://localhost/api/mai-search/vote", {
        body: JSON.stringify({ searchId: "s-1", vote: "good" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
    );
    expect(validRes.status).toBe(200);
    expect(await validRes.json()).toEqual({ recorded: false, success: true });
  });

  it("famille 256 Ko public (site/assistant) : rejette un flux chunked > 256 Ko en 413 sans allocation complète", async () => {
    const { POST } = await import("@/app/(chat)/api/site/assistant/route");

    const { request: oversized, stats } = makeChunkedRequest(
      "http://localhost/api/site/assistant",
      { chunkCount: 40, chunkSize: 32 * 1024 } // 1,28 Mo > 256 Ko
    );
    const res = await POST(oversized);
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("payload_too_large");
    expect(stats.cancelled).toBe(true);
    expect(stats.pulled).toBeLessThan(40);
  });

  it("famille 1 Mo contenu riche (document) : rejette un flux chunked > 1 Mo en 413 sans allocation complète", async () => {
    requireUserMock.mockResolvedValueOnce({
      user: { email: "alice@example.com", id: "user-alice", tier: "Pro" },
      userId: "user-alice",
    });
    const { POST } = await import("@/app/(chat)/api/document/route");

    const { request: oversized, stats } = makeChunkedRequest(
      "http://localhost/api/document?id=doc-1",
      { chunkCount: 40, chunkSize: 64 * 1024 } // 2,5 Mo > 1 Mo
    );
    const res = await POST(oversized);
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("payload_too_large");
    expect(stats.cancelled).toBe(true);
    expect(stats.pulled).toBeLessThan(40);
  });

  it("famille 2 Mo webhook (webhooks/connectors/github) : renvoie 413 avant toute vérification HMAC même avec signature invalide", async () => {
    verifyGitHubSignatureMock.mockClear();
    const { POST } = await import(
      "@/app/(chat)/api/webhooks/connectors/[provider]/route"
    );

    const { request: oversized, stats } = makeChunkedRequest(
      "http://localhost/api/webhooks/connectors/github",
      {
        chunkCount: 64,
        chunkSize: 64 * 1024, // 4 Mo > 2 Mo
        headers: {
          "x-github-event": "installation",
          "x-hub-signature-256": "sha256=invalide",
        },
      }
    );

    const res = await POST(oversized, {
      params: Promise.resolve({ provider: "github" }),
    });
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("payload_too_large");
    expect(stats.cancelled).toBe(true);
    expect(stats.pulled).toBeLessThan(64);
    expect(verifyGitHubSignatureMock).not.toHaveBeenCalled();
  });
});
