import "server-only";

import type { ConnectorOAuthProviderSpec } from "./oauth-engine";
import type { RefreshConfig } from "./oauth-refresh";

/**
 * Résolution serveur-only des configurations OAuth / GitHub App des
 * connecteurs officiels v1 depuis les variables d'environnement.
 *
 * Les noms canoniques `*_OAUTH_CLIENT_ID` / `*_OAUTH_CLIENT_SECRET` sont lus
 * en priorité, avec repli sur les alias courts sans `_OAUTH_` (ex.
 * `CANVA_CLIENT_ID`, `CLOUDFLARE_CLIENT_ID`) pour éviter un bouton désactivé
 * lorsqu'une instance configure les noms courts. Les variables `AUTH_*`
 * (authentification mAI) restent strictement isolées.
 */

function firstEnv(...keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) {
      return value;
    }
  }
  return undefined;
}

export function getGoogleOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = firstEnv("GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_CLIENT_ID");
  const clientSecret = firstEnv(
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "GOOGLE_CLIENT_SECRET"
  );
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
  const clientId = firstEnv("NOTION_OAUTH_CLIENT_ID", "NOTION_CLIENT_ID");
  const clientSecret = firstEnv(
    "NOTION_OAUTH_CLIENT_SECRET",
    "NOTION_CLIENT_SECRET"
  );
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
  const clientId = firstEnv("VERCEL_OAUTH_CLIENT_ID", "VERCEL_CLIENT_ID");
  const clientSecret = firstEnv(
    "VERCEL_OAUTH_CLIENT_SECRET",
    "VERCEL_CLIENT_SECRET"
  );
  const slug = firstEnv("VERCEL_OAUTH_SLUG", "VERCEL_INTEGRATION_SLUG");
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
  const clientId = firstEnv(
    "GITHUB_APP_CLIENT_ID",
    "GITHUB_OAUTH_CLIENT_ID",
    "GITHUB_CLIENT_ID"
  );
  const clientSecret = firstEnv(
    "GITHUB_APP_CLIENT_SECRET",
    "GITHUB_OAUTH_CLIENT_SECRET",
    "GITHUB_CLIENT_SECRET"
  );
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
  const clientId = firstEnv("DISCORD_OAUTH_CLIENT_ID", "DISCORD_CLIENT_ID");
  const clientSecret = firstEnv(
    "DISCORD_OAUTH_CLIENT_SECRET",
    "DISCORD_CLIENT_SECRET"
  );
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
  const clientId = firstEnv(
    "CLOUDFLARE_OAUTH_CLIENT_ID",
    "CLOUDFLARE_CLIENT_ID"
  );
  const clientSecret = firstEnv(
    "CLOUDFLARE_OAUTH_CLIENT_SECRET",
    "CLOUDFLARE_CLIENT_SECRET"
  );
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
  const clientId = firstEnv("CANVA_OAUTH_CLIENT_ID", "CANVA_CLIENT_ID");
  const clientSecret = firstEnv(
    "CANVA_OAUTH_CLIENT_SECRET",
    "CANVA_CLIENT_SECRET"
  );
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
  const clientId = firstEnv("SUPABASE_OAUTH_CLIENT_ID", "SUPABASE_CLIENT_ID");
  const clientSecret = firstEnv(
    "SUPABASE_OAUTH_CLIENT_SECRET",
    "SUPABASE_CLIENT_SECRET"
  );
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

export function getTodoistOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = firstEnv("TODOIST_OAUTH_CLIENT_ID", "TODOIST_CLIENT_ID");
  const clientSecret = firstEnv(
    "TODOIST_OAUTH_CLIENT_SECRET",
    "TODOIST_CLIENT_SECRET"
  );
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["todoist.com"],
    authorizeUrl: "https://todoist.com/oauth/authorize",
    clientId,
    clientSecret,
    id: "todoist",
    scopeSeparator: ",",
    tokenAuthMethod: "body",
    tokenUrl: "https://todoist.com/oauth/access_token",
    usePkce: false,
  };
}

export function getLinearOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = firstEnv("LINEAR_OAUTH_CLIENT_ID", "LINEAR_CLIENT_ID");
  const clientSecret = firstEnv(
    "LINEAR_OAUTH_CLIENT_SECRET",
    "LINEAR_CLIENT_SECRET"
  );
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["linear.app", "api.linear.app"],
    authorizeUrl: "https://linear.app/oauth/authorize",
    clientId,
    clientSecret,
    id: "linear",
    scopeSeparator: ",",
    tokenAuthMethod: "body",
    tokenUrl: "https://api.linear.app/oauth/token",
    usePkce: true,
  };
}

export function getHuggingFaceOAuthSpec(): ConnectorOAuthProviderSpec | null {
  const clientId = firstEnv(
    "HUGGINGFACE_OAUTH_CLIENT_ID",
    "HUGGINGFACE_CLIENT_ID",
    "HF_OAUTH_CLIENT_ID"
  );
  const clientSecret = firstEnv(
    "HUGGINGFACE_OAUTH_CLIENT_SECRET",
    "HUGGINGFACE_CLIENT_SECRET",
    "HF_OAUTH_CLIENT_SECRET"
  );
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: ["huggingface.co"],
    authorizeUrl: "https://huggingface.co/oauth/authorize",
    clientId,
    clientSecret,
    id: "huggingface",
    tokenAuthMethod: "basic",
    tokenUrl: "https://huggingface.co/oauth/token",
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
    case "huggingface":
      return getHuggingFaceOAuthSpec();
    case "linear":
      return getLinearOAuthSpec();
    case "notion":
      return getNotionOAuthSpec();
    case "supabase":
      return getSupabaseOAuthSpec();
    case "todoist":
      return getTodoistOAuthSpec();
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
        getGitHubOAuthUserSpec() !== null
    );
  }
  return getConnectorOAuthSpec(provider) !== null;
}
