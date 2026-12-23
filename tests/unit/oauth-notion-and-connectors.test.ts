import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getAuthOAuthProviderSpec } from "@/lib/auth/oauth/config";
import {
  getConnectorOAuthSpec,
  getConnectorRefreshConfig,
} from "@/lib/connectors/provider-oauth-config";
import {
  getConnectorDefinition,
  isOfficialConnectorId,
} from "@/lib/connectors/registry";
import { getIntegrationProvider } from "@/lib/integrations/providers";

describe("OAuth Notion JSON & connecteur Supabase", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.AUTH_NOTION_CLIENT_ID = "notion-auth-id";
    process.env.AUTH_NOTION_CLIENT_SECRET = "notion-auth-secret";
    process.env.NOTION_OAUTH_CLIENT_ID = "notion-conn-id";
    process.env.NOTION_OAUTH_CLIENT_SECRET = "notion-conn-secret";
    process.env.SUPABASE_OAUTH_CLIENT_ID = "supabase-id";
    process.env.SUPABASE_OAUTH_CLIENT_SECRET = "supabase-secret";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("configure Notion en JSON + Basic Auth dans mAI Auth et dans les connecteurs", () => {
    const authSpec = getAuthOAuthProviderSpec("notion");
    expect(authSpec).not.toBeNull();
    expect(authSpec?.tokenAuthMethod).toBe("basic");
    expect(authSpec?.tokenBodyFormat).toBe("json");

    const connSpec = getConnectorOAuthSpec("notion");
    expect(connSpec).not.toBeNull();
    expect(connSpec?.tokenAuthMethod).toBe("basic");
    expect(connSpec?.tokenBodyFormat).toBe("json");

    const refreshSpec = getConnectorRefreshConfig("notion");
    expect(refreshSpec?.tokenBodyFormat).toBe("json");
  });

  it("déclare Supabase comme connecteur OAuth officiel avec repli jeton", () => {
    expect(isOfficialConnectorId("supabase")).toBe(true);
    const def = getConnectorDefinition("supabase");
    expect(def).toBeDefined();
    expect(def?.authModes).toContain("oauth");
    expect(def?.authModes).toContain("token");
    expect(getIntegrationProvider("supabase")).toBeDefined();

    const spec = getConnectorOAuthSpec("supabase");
    expect(spec).not.toBeNull();
    expect(spec?.usePkce).toBe(true);
    expect(spec?.tokenAuthMethod).toBe("basic");
  });
});
