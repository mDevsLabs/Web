import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Le relais `/api/site/v1/devices` ne doit jamais servir de mandataire :
 *  - sans session locale, la réponse est 401 et le backend n'est pas appelé ;
 *  - un `Authorization` fourni par le client n'est jamais relayé — seul le
 *    Bearer issu du cookie httpOnly vérifié l'est ;
 *  - `x-forwarded-for` client n'est pas transmis à l'appel sortant.
 */

vi.mock("@/lib/auth/require-user", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/site/session-bearer", () => ({
  resolveAuthorizationHeader: vi.fn(),
}));
vi.mock("@/lib/ratelimit", () => ({
  checkApiRateLimit: vi.fn(async () => ({ allowed: true })),
}));

import { requireUser } from "@/lib/auth/require-user";
import { checkApiRateLimit } from "@/lib/ratelimit";
import { resolveAuthorizationHeader } from "@/lib/site/session-bearer";

const requireUserMock = vi.mocked(requireUser);
const bearerMock = vi.mocked(resolveAuthorizationHeader);
const rateLimitMock = vi.mocked(checkApiRateLimit);

const CB_URL = "http://localhost/api/site/v1/devices";

function request(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1]
) {
  return new NextRequest(url, init);
}

describe("relais des appareils — session et en-têtes", () => {
  beforeEach(() => {
    requireUserMock.mockReset();
    bearerMock.mockReset();
    rateLimitMock.mockReset();
    rateLimitMock.mockResolvedValue({ allowed: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuse une requête anonyme portant un Bearer forgé, sans appeler le backend", async () => {
    requireUserMock.mockResolvedValue(null as never);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { GET } = await import("@/app/(chat)/api/site/v1/devices/route");
    const response = await GET(
      request(CB_URL, {
        headers: {
          authorization: "Bearer fake",
          "x-forwarded-for": "1.2.3.4",
        },
      })
    );

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    // Le Bearer client n'a même pas été résolu : requireUser tranche avant.
    expect(bearerMock).not.toHaveBeenCalled();
  });

  it("ne relaie ni le Bearer ni l'IP fournis par le client", async () => {
    requireUserMock.mockResolvedValue({
      userId: "user_1",
      user: { id: "user_1" },
    } as never);
    bearerMock.mockResolvedValue("Bearer session-du-cookie");
    const fetchMock = vi.fn(async () =>
      Response.json({ devices: [{ id: "dev_1" }] })
    );
    vi.stubGlobal("fetch", fetchMock);

    const { GET } = await import("@/app/(chat)/api/site/v1/devices/route");
    const response = await GET(
      request(CB_URL, {
        headers: {
          authorization: "Bearer fake",
          "user-agent": "Mozilla/5.0 test",
          "x-forwarded-for": "1.2.3.4",
        },
      })
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, outgoing] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    const headers = outgoing.headers as Record<string, string>;

    expect(headers.Authorization).toBe("Bearer session-du-cookie");
    expect(headers.Authorization).not.toContain("fake");
    expect(headers["X-Forwarded-For"]).toBeUndefined();
    expect(headers["User-Agent"]).toBe("Mozilla/5.0 test");
  });

  it("applique le rate-limit par utilisateur et par IP avant l'appel sortant", async () => {
    requireUserMock.mockResolvedValue({
      userId: "user_1",
      user: { id: "user_1" },
    } as never);
    rateLimitMock.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { GET } = await import("@/app/(chat)/api/site/v1/devices/route");
    const response = await GET(request(CB_URL));

    expect(response.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rateLimitMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "site_devices", userId: "user_1" })
    );
  });

  it("DELETE exige la session et encode l'identifiant dans le chemin sortant", async () => {
    requireUserMock.mockResolvedValue({
      userId: "user_1",
      user: { id: "user_1" },
    } as never);
    bearerMock.mockResolvedValue("Bearer session-du-cookie");
    const fetchMock = vi.fn(async () => Response.json({ success: true }));
    vi.stubGlobal("fetch", fetchMock);

    const { DELETE } = await import(
      "@/app/(chat)/api/site/v1/devices/[id]/route"
    );
    const response = await DELETE(
      request(`${CB_URL}/..%2Fadmin`, {
        headers: { authorization: "Bearer fake" },
      }),
      { params: Promise.resolve({ id: "../admin" }) }
    );

    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(String(url)).toBe("https://mai.val.run/v1/devices/..%2Fadmin");
    expect(
      (init as RequestInit).headers as Record<string, string>
    ).toMatchObject({ Authorization: "Bearer session-du-cookie" });
  });
});
