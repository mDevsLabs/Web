import "server-only";

import type { ConnectorOAuthProviderSpec } from "./oauth-engine";
import type { RefreshConfig } from "./oauth-refresh";

/**
 * Résolution serveur-only des configurations OAuth / GitHub App des
 * connecteurs officiels v1 depuis les variables d'environnement.
 */

export function getGoogleOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["oauth2.googleapis.com", "accounts.google.com"],
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    clientId,
    clientSecret,
    extraAuthParams: {
      access_type: "offline",
      prompt: "consent",
    },
    id: "google",
    incrementalScopes: true,
    tokenAuthMethod: "body",
    tokenUrl: "https://oauth2.googleapis.com/token",
    usePkce: true,
  };
}

export function getNotionOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.NOTION_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.NOTION_OAUTH_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["api.notion.com"],
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    clientId,
    clientSecret,
    extraAuthParams: {
      owner: "user",
    },
    id: "notion",
    tokenAuthMethod: "basic",
    tokenBodyFormat: "json",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    usePkce: false,
  };
}

export function getVercelOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.VERCEL_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.VERCEL_OAUTH_CLIENT_SECRET?.trim();
  const slug =
    process.env.VERCEL_OAUTH_SLUG?.trim() ||
    process.env.VERCEL_INTEGRATION_SLUG?.trim();
  if (!(clientId && clientSecret && slug)) {
    return null;
  }
  return {
    allowedHosts: ["vercel.com", "api.vercel.com"],
    authorizeUrl: `https://vercel.com/integrations/${encodeURIComponent(slug)}/new`,
    clientId,
    clientSecret,
    id: "vercel",
    integrationInstallFlow: true,
    tokenAuthMethod: "body",
    tokenUrl: "https://api.vercel.com/v2/oauth/access_token",
    usePkce: false,
  };
}

export function getGitHubOAuthUserSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.GITHUB_APP_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_APP_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["github.com"],
    authorizeUrl: "https://github.com/login/oauth/authorize",
    clientId,
    clientSecret,
    id: "github",
    tokenAuthMethod: "body",
    tokenUrl: "https://github.com/login/oauth/access_token",
    usePkce: true,
  };
}

export function getDiscordOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.DISCORD_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.DISCORD_OAUTH_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["discord.com"],
    authorizeUrl: "https://discord.com/api/oauth2/authorize",
    clientId,
    clientSecret,
    id: "discord",
    tokenAuthMethod: "body",
    tokenUrl: "https://discord.com/api/oauth2/token",
    usePkce: true,
  };
}

export function getCloudflareOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.CLOUDFLARE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["dash.cloudflare.com"],
    authorizeUrl: "https://dash.cloudflare.com/oauth2/auth",
    clientId,
    clientSecret,
    id: "cloudflare",
    tokenAuthMethod: "basic",
    tokenUrl: "https://dash.cloudflare.com/oauth2/token",
    usePkce: true,
  };
}

export function getCanvaOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.CANVA_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.CANVA_OAUTH_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["www.canva.com", "api.canva.com"],
    authorizeUrl: "https://www.canva.com/api/oauth/authorize",
    clientId,
    clientSecret,
    id: "canva",
    tokenAuthMethod: "basic",
    tokenUrl: "https://api.canva.com/rest/v1/oauth/token",
    usePkce: true,
  };
}

export function getSupabaseOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = process.env.SUPABASE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.SUPABASE_OAUTH_CLIENT_SECRET?.trim();
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["api.supabase.com"],
    authorizeUrl: "https://api.supabase.com/v1/oauth/authorize",
    clientId,
    clientSecret,
    id: "supabase",
    tokenAuthMethod: "basic",
    tokenUrl: "https://api.supabase.com/v1/oauth/token",
    usePkce: true,
  };
}

export function getConnectorOAuthSpec(
  provider: string
): ConnectorOAuthProviderSpec | null {
  switch (provider) {
    case "canva":
      return getCanvaOAuthSpec();
    case "cloudflare":
      return getCloudflareOAuthSpec();
    case "discord":
      return getDiscordOAuthSpec();
    case "google":
      return getGoogleOAuthSpec();
    case "notion":
      return getNotionOAuthSpec();
    case "supabase":
      return getSupabaseOAuthSpec();
    case "vercel":
      return getVercelOAuthSpec();
    case "github":
      return getGitHubOAuthUserSpec();
    default:
      return null;
  }
}

export function getConnectorRefreshConfig(
  provider: string
): RefreshConfig | null {
  const spec = getConnectorOAuthSpec(provider);
  if (!spec) {
    return null;
  }
  return {
    allowedHosts: spec.allowedHosts,
    clientId: spec.clientId,
    clientSecret: spec.clientSecret,
    tokenAuthMethod: spec.tokenAuthMethod,
    tokenBodyFormat: spec.tokenBodyFormat,
    tokenUrl: spec.tokenUrl,
  };
}

export function isConnectorOAuthConfigured(provider: string): boolean {
  if (provider === "github") {
    return Boolean(
      (process.env.GITHUB_APP_ID?.trim() &&
        process.env.GITHUB_APP_SLUG?.trim() &&
        process.env.GITHUB_APP_PRIVATE_KEY?.trim()) ||
        (process.env.GITHUB_APP_CLIENT_ID?.trim() &&
          process.env.GITHUB_APP_CLIENT_SECRET?.trim())
    );
  }
  return getConnectorOAuthSpec(provider) !== null;
}
