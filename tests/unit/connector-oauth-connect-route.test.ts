import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockRequireUser = vi.fn();
vi.mock("@/lib/auth/require-user", () => ({
  requireUser: () => mockRequireUser(),
}));

import { GET } from "@/app/(chat)/api/integration/[provider]/oauth/connect/route";

describe("GET /api/integration/[provider]/oauth/connect", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      "MCP_ENCRYPTION_KEY",
      "CANVA_OAUTH_CLIENT_ID",
      "CANVA_OAUTH_CLIENT_SECRET",
    ]) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.MCP_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    mockRequireUser.mockResolvedValue({ userId: "42" });
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.clearAllMocks();
  });

  it("redirige proprement la navigation HTML vers la fiche plugin si les identifiants OAuth Canva manquent", async () => {
    const request = new NextRequest(
      "https://example.com/api/integration/canva/oauth/connect",
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "sec-fetch-site": "same-origin",
        },
      }
    );

    const response = await GET(request, {
      params: Promise.resolve({ provider: "canva" }),
    });

    expect(response.status).toBe(307);
    const location = response.headers.get("location") ?? "";
    const parsed = new URL(location);
    expect(parsed.pathname).toBe("/tools/plugins/canva");
    const errMsg = parsed.searchParams.get("error") ?? "";
    expect(errMsg).toContain("Canva");
    expect(errMsg).not.toMatch(/sur cette instance/i);
  });

  it("renvoie un 503 JSON quand le client demande explicitement du JSON", async () => {
    const request = new NextRequest(
      "https://example.com/api/integration/canva/oauth/connect",
      {
        headers: {
          accept: "application/json",
          "sec-fetch-site": "same-origin",
        },
      }
    );

    const response = await GET(request, {
      params: Promise.resolve({ provider: "canva" }),
    });

    expect(response.status).toBe(503);
    const body = (await response.json()) as { message?: string };
    expect(body.message).toContain("Canva");
    expect(body.message ?? "").not.toMatch(/sur cette instance/i);
  });

  it("redirige proprement vers la fiche plugin (et non un JSON brut) si le coffre est absent sur navigation HTML", async () => {
    delete process.env.MCP_ENCRYPTION_KEY;
    const request = new NextRequest(
      "https://example.com/api/integration/cloudflare/oauth/connect",
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "sec-fetch-site": "same-origin",
        },
      }
    );

    const response = await GET(request, {
      params: Promise.resolve({ provider: "cloudflare" }),
    });

    expect(response.status).toBe(307);
    const parsed = new URL(response.headers.get("location") ?? "");
    expect(parsed.pathname).toBe("/tools/plugins/cloudflare");
    expect(parsed.searchParams.get("error") ?? "").not.toMatch(
      /sur cette instance/i
    );
  });
});
