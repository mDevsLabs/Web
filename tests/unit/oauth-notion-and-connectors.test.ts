import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getAuthOAuthProviderSpec } from "@/lib/auth/oauth/config";
import {
  getConnectorOAuthSpec,
  getConnectorRefreshConfig,
  isConnectorOAuthConfigured,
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

  it("accepte les alias courts sans _OAUTH_ et n'expose pas OAuth pour Cloudflare ni Canva", () => {
    delete process.env.DISCORD_OAUTH_CLIENT_ID;
    delete process.env.DISCORD_OAUTH_CLIENT_SECRET;
    process.env.DISCORD_CLIENT_ID = "discord-short-id";
    process.env.DISCORD_CLIENT_SECRET = "discord-short-secret";

    expect(isConnectorOAuthConfigured("discord")).toBe(true);
    expect(getConnectorOAuthSpec("discord")?.clientId).toBe("discord-short-id");
    expect(isConnectorOAuthConfigured("cloudflare")).toBe(false);
    expect(getConnectorOAuthSpec("cloudflare")).toBeNull();
    expect(isConnectorOAuthConfigured("canva")).toBe(false);
    expect(getConnectorOAuthSpec("canva")).toBeNull();
    expect(isOfficialConnectorId("canva")).toBe(false);
    expect(getIntegrationProvider("canva")).toBeUndefined();
    expect(getConnectorDefinition("cloudflare")?.authModes).toEqual(["token"]);
  });

  it("transmet tokenOriginAllowlist sur tous les appels safeFetchText authentifiés OAuth et adaptateurs", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..", "..");
    const files = [
      "lib/connectors/oauth-engine.ts",
      "lib/connectors/oauth-refresh.ts",
      "lib/connectors/oauth-identity.ts",
      "lib/auth/oauth/exchange.ts",
      "lib/connectors/github/app-auth.ts",
      "lib/connectors/cloudflare/index-adapter.ts",
      "lib/connectors/discord/index-adapter.ts",
      "lib/connectors/github/index-adapter.ts",
      "lib/connectors/google/index-adapter.ts",
      "lib/connectors/notion/index-adapter.ts",
      "lib/connectors/supabase/index-adapter.ts",
      "lib/connectors/todoist/index-adapter.ts",
      "lib/connectors/linear/index-adapter.ts",
      "lib/connectors/huggingface/index-adapter.ts",
      "lib/connectors/vercel/index-adapter.ts",
      "lib/plugins/packs/dev/github/extended-read.ts",
      "lib/plugins/packs/productivite/google/drive.ts",
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
      expect(content, rel).toContain("tokenOriginAllowlist:");
    }
  });

  it("configure les connecteurs OAuth Todoist, Linear et Hugging Face avec leurs séparateurs de scopes et PKCE", () => {
    process.env.TODOIST_OAUTH_CLIENT_ID = "todoist-id";
    process.env.TODOIST_OAUTH_CLIENT_SECRET = "todoist-secret";
    process.env.LINEAR_OAUTH_CLIENT_ID = "linear-id";
    process.env.LINEAR_OAUTH_CLIENT_SECRET = "linear-secret";
    process.env.HUGGINGFACE_OAUTH_CLIENT_ID = "hf-id";
    process.env.HUGGINGFACE_OAUTH_CLIENT_SECRET = "hf-secret";

    const todoist = getConnectorOAuthSpec("todoist");
    expect(todoist?.authorizeUrl).toBe("https://todoist.com/oauth/authorize");
    expect(todoist?.tokenUrl).toBe("https://todoist.com/oauth/access_token");
    expect(todoist?.scopeSeparator).toBe(",");
    expect(isOfficialConnectorId("todoist")).toBe(true);
    expect(getIntegrationProvider("todoist")).toBeDefined();

    const linear = getConnectorOAuthSpec("linear");
    expect(linear?.authorizeUrl).toBe("https://linear.app/oauth/authorize");
    expect(linear?.tokenUrl).toBe("https://api.linear.app/oauth/token");
    expect(linear?.scopeSeparator).toBe(",");
    expect(linear?.usePkce).toBe(true);
    expect(isOfficialConnectorId("linear")).toBe(true);

    const hf = getConnectorOAuthSpec("huggingface");
    expect(hf?.authorizeUrl).toBe("https://huggingface.co/oauth/authorize");
    expect(hf?.tokenUrl).toBe("https://huggingface.co/oauth/token");
    expect(hf?.tokenAuthMethod).toBe("basic");
    expect(hf?.usePkce).toBe(true);
    expect(isOfficialConnectorId("huggingface")).toBe(true);
    expect(getIntegrationProvider("huggingface")).toBeDefined();
  });
});
