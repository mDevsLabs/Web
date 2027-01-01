import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  DEFAULT_OPENROUTER_BASE_URL,
  isNetlifyAiGatewayUrl,
  isNetlifyGuardrailBlockError,
  resolveOpenRouterApiKey,
  resolveOpenRouterBaseUrl,
} from "@/lib/ai/providers";

describe("resolveOpenRouterBaseUrl — protection contre le détournement Netlify AI Gateway", () => {
  it("ignore OPENROUTER_BASE_URL=/.netlify/ai dès qu'une vraie clé sk-or- est configurée", () => {
    const resolved = resolveOpenRouterBaseUrl({
      env: {
        OPENROUTER_API_KEY: "sk-or-v1-test-key",
        OPENROUTER_BASE_URL:
          "https://6b37aed49e8340a0d9626211--mai-officiel.netlify.app/.netlify/ai",
      },
    });

    expect(resolved).toBe(DEFAULT_OPENROUTER_BASE_URL);
  });

  it("ignore /.netlify/ai aussi lorsque MAI_OPENROUTER_API_KEY contient la clé sk-or-", () => {
    const resolved = resolveOpenRouterBaseUrl({
      env: {
        MAI_OPENROUTER_API_KEY: "sk-or-v1-dedicated",
        OPENROUTER_API_KEY: "eyJhbGciOiJIUzI1NiJ9.netlify-gateway-token",
        OPENROUTER_BASE_URL: "https://mai-officiel.netlify.app/.netlify/ai/v1",
      },
    });

    expect(resolved).toBe(DEFAULT_OPENROUTER_BASE_URL);
    expect(
      resolveOpenRouterApiKey({
        env: {
          MAI_OPENROUTER_API_KEY: "sk-or-v1-dedicated",
          OPENROUTER_API_KEY: "eyJhbGciOiJIUzI1NiJ9.netlify-gateway-token",
        },
      })
    ).toBe("sk-or-v1-dedicated");
  });

  it("respecte un opt-in explicite MAI_ALLOW_NETLIFY_AI_GATEWAY=true ou une base URL personnalisée non-Netlify", () => {
    expect(
      resolveOpenRouterBaseUrl({
        env: {
          MAI_ALLOW_NETLIFY_AI_GATEWAY: "true",
          OPENROUTER_API_KEY: "sk-or-v1-test-key",
          OPENROUTER_BASE_URL: "https://mai-officiel.netlify.app/.netlify/ai/",
        },
      })
    ).toBe("https://mai-officiel.netlify.app/.netlify/ai");

    expect(
      resolveOpenRouterBaseUrl({
        env: {
          OPENROUTER_API_KEY: "sk-or-v1-test-key",
          OPENROUTER_BASE_URL: "https://proxy.exemple.fr/v1/",
        },
      })
    ).toBe("https://proxy.exemple.fr/v1");
  });

  it("conserve /.netlify/ai si aucune clé sk-or- n'est présente (jeton Netlify seul) et détecte le blocage guardrails 404", () => {
    const baseUrl = resolveOpenRouterBaseUrl({
      env: {
        OPENROUTER_API_KEY: "eyJhbGciOiJIUzI1NiJ9.netlify-gateway-token",
        OPENROUTER_BASE_URL: "https://mai-officiel.netlify.app/.netlify/ai",
      },
    });

    expect(baseUrl).toBe("https://mai-officiel.netlify.app/.netlify/ai");
    expect(isNetlifyAiGatewayUrl(baseUrl)).toBe(true);
    expect(
      isNetlifyGuardrailBlockError(
        404,
        "0 endpoints out of 1 requested are available matching your guardrail restrictions and data policy: Free model training violation (guardrail), ZDR violation (guardrail)",
        baseUrl
      )
    ).toBe(true);
    expect(
      isNetlifyGuardrailBlockError(
        404,
        "0 endpoints out of 1 requested are available matching your guardrail restrictions",
        DEFAULT_OPENROUTER_BASE_URL
      )
    ).toBe(false);
  });
});
