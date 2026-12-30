import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authenticateSessionMock, enforceApiRateLimitMock } = vi.hoisted(() => ({
  authenticateSessionMock: vi.fn(),
  enforceApiRateLimitMock: vi.fn(),
}));

vi.mock("@/lib/site/session-auth", () => ({
  authenticateSession: authenticateSessionMock,
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: enforceApiRateLimitMock,
}));

import { POST } from "@/app/(chat)/api/site/support/upload/route";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

describe("S-02 — Upload support : limitation de débit et client SQL partagé", () => {
  beforeEach(() => {
    authenticateSessionMock.mockReset();
    enforceApiRateLimitMock.mockReset();
    authenticateSessionMock.mockResolvedValue({
      identity: { userId: "user-support-1" },
      ok: true,
    });
  });

  it("renvoie 429 avant toute lecture du corps multipart quand la limite est dépassée", async () => {
    enforceApiRateLimitMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "rate_limited" }), {
        headers: { "Retry-After": "60" },
        status: 429,
      })
    );

    let bodyPulled = false;
    // highWaterMark: 0 évite le pull anticipé du constructeur ReadableStream
    // afin de vérifier qu'aucun consommateur ne lit le corps avant le 429.
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          bodyPulled = true;
          controller.enqueue(new Uint8Array([1, 2, 3]));
          controller.close();
        },
      },
      { highWaterMark: 0 }
    );

    const req = new NextRequest("https://mai.example/api/site/support/upload", {
      body: stream,
      duplex: "half",
      headers: {
        "content-type": "multipart/form-data; boundary=----test",
        origin: "https://mai.example",
      },
      method: "POST",
    } as unknown as ConstructorParameters<typeof NextRequest>[1]);

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(enforceApiRateLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "file_upload",
        userId: "user-support-1",
      })
    );
    expect(bodyPulled).toBe(false);
    expect(req.bodyUsed).toBe(false);
  });

  it("réutilise getHttpSql() au lieu de créer neon(url) à chaque requête", () => {
    const src = readFileSync(
      path.join(ROOT, "app/(chat)/api/site/support/upload/route.ts"),
      "utf8"
    );
    expect(src).toContain("getHttpSql()");
    expect(src).not.toContain("neon(url)");
  });
});
