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
      "NOTION_OAUTH_CLIENT_ID",
      "NOTION_OAUTH_CLIENT_SECRET",
      "NOTION_CLIENT_ID",
      "NOTION_CLIENT_SECRET",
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

  it("redirige proprement la navigation HTML vers la fiche plugin si les identifiants OAuth Notion manquent", async () => {
    const request = new NextRequest(
      "https://example.com/api/integration/notion/oauth/connect",
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "sec-fetch-site": "same-origin",
        },
      }
    );

    const response = await GET(request, {
      params: Promise.resolve({ provider: "notion" }),
    });

    expect(response.status).toBe(307);
    const location = response.headers.get("location") ?? "";
    const parsed = new URL(location);
    expect(parsed.pathname).toBe("/tools/plugins/notion");
    const errMsg = parsed.searchParams.get("error") ?? "";
    expect(errMsg).toContain("Notion");
    expect(errMsg).not.toMatch(/sur cette instance/i);
  });

  it("renvoie un 503 JSON quand le client demande explicitement du JSON", async () => {
    const request = new NextRequest(
      "https://example.com/api/integration/notion/oauth/connect",
      {
        headers: {
          accept: "application/json",
          "sec-fetch-site": "same-origin",
        },
      }
    );

    const response = await GET(request, {
      params: Promise.resolve({ provider: "notion" }),
    });

    expect(response.status).toBe(503);
    const body = (await response.json()) as { message?: string };
    expect(body.message).toContain("Notion");
    expect(body.message ?? "").not.toMatch(/sur cette instance/i);
  });

  it("redirige proprement vers la fiche plugin (et non un JSON brut) si le coffre est absent sur navigation HTML", async () => {
    delete process.env.MCP_ENCRYPTION_KEY;
    const request = new NextRequest(
      "https://example.com/api/integration/supabase/oauth/connect",
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "sec-fetch-site": "same-origin",
        },
      }
    );

    const response = await GET(request, {
      params: Promise.resolve({ provider: "supabase" }),
    });

    expect(response.status).toBe(307);
    const parsed = new URL(response.headers.get("location") ?? "");
    expect(parsed.pathname).toBe("/tools/plugins/supabase");
    expect(parsed.searchParams.get("error") ?? "").not.toMatch(
      /sur cette instance/i
    );
  });

  it("refuse OAuth sur Cloudflare (jeton API uniquement) et renvoie 404 pour Canva supprimé", async () => {
    const cfReq = new NextRequest(
      "https://example.com/api/integration/cloudflare/oauth/connect",
      {
        headers: {
          accept: "application/json",
          "sec-fetch-site": "same-origin",
        },
      }
    );
    const cfRes = await GET(cfReq, {
      params: Promise.resolve({ provider: "cloudflare" }),
    });
    expect(cfRes.status).toBe(400);
    const cfBody = (await cfRes.json()) as { message?: string };
    expect(cfBody.message).toContain("jeton");

    const canvaReq = new NextRequest(
      "https://example.com/api/integration/canva/oauth/connect",
      {
        headers: {
          accept: "application/json",
          "sec-fetch-site": "same-origin",
        },
      }
    );
    const canvaRes = await GET(canvaReq, {
      params: Promise.resolve({ provider: "canva" }),
    });
    expect(canvaRes.status).toBe(404);
  });
});
