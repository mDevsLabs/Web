import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  connectorErrorMessage,
  translateHttpStatusToConnectorError,
} from "@/lib/connectors/errors";
import { createPkcePair } from "@/lib/mcp/oauth/shared";
import {
  newNonce,
  openState,
  STATE_TTL_MS,
  sealState,
} from "@/lib/plugins/core/oauth-state";

describe("OAuth PKCE, anti-CSRF state et traduction des erreurs connecteurs", () => {
  it("génère une paire PKCE S256 valide et unique", () => {
    const a = createPkcePair();
    const b = createPkcePair();
    expect(a.codeChallengeMethod).toBe("S256");
    expect(a.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(a.codeChallenge.length).toBeGreaterThanOrEqual(43);
    expect(a.codeVerifier).not.toBe(b.codeVerifier);
    expect(a.codeChallenge).not.toBe(b.codeChallenge);
  });

  it("refuse un state OAuth expiré ou altéré (anti-CSRF)", () => {
    process.env.MCP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const nonce = newNonce();
    const state = sealState({
      i: "github",
      n: nonce,
      p: "connector:github",
      r: "/tools/plugins/github",
      u: "user-1",
      x: Date.now() + STATE_TTL_MS,
    });
    expect(openState(state, { nonce, provider: "connector:github" })?.u).toBe(
      "user-1"
    );
    expect(
      openState(state, { nonce: "mauvais-nonce", provider: "connector:github" })
    ).toBeNull();
    const tamperedIdx = Math.floor(state.length / 2);
    const tamperedChar = state[tamperedIdx] === "A" ? "B" : "A";
    const tampered =
      state.slice(0, tamperedIdx) + tamperedChar + state.slice(tamperedIdx + 1);
    expect(
      openState(tampered, { nonce, provider: "connector:github" })
    ).toBeNull();

    const expired = sealState({
      i: "github",
      n: nonce,
      p: "connector:github",
      r: "/tools/plugins/github",
      u: "user-1",
      x: Date.now() - 10_000,
    });
    expect(
      openState(expired, { nonce, provider: "connector:github" })
    ).toBeNull();
  });

  it("traduit HTTP 401, 403, 429 (Retry-After) et 5xx en français actionnable sans message brut", () => {
    const e401 = translateHttpStatusToConnectorError(401, "GitHub");
    expect(e401.code).toBe("reconnect_required");
    expect(e401.message).toContain("reconnecter");

    const e403 = translateHttpStatusToConnectorError(403, "Google");
    expect(e403.code).toBe("scope_missing");
    expect(e403.message).toContain("autorisations");

    const e429 = translateHttpStatusToConnectorError(429, "Notion", "45");
    expect(e429.code).toBe("rate_limited");
    expect(e429.retryAfterSeconds).toBe(45);
    expect(e429.message).toContain("45 s");

    const e503 = translateHttpStatusToConnectorError(503, "Vercel");
    expect(e503.code).toBe("upstream_unavailable");
    expect(e503.message).toContain("indisponible");

    expect(connectorErrorMessage("vault_unconfigured", "GitHub")).toContain(
      "coffre de secrets"
    );
  });
});
