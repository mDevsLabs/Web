import "server-only";

import { readEnv } from "@/lib/utils/env";
import { AUTH_OAUTH_PROVIDER_IDS, type AuthOAuthProviderId } from "./providers";

/**
 * Configuration OAuth 2.0 / OIDC dédiée à l'authentification mAI.
 *
 * Toutes les variables sont préfixées `AUTH_*` et strictement séparées des
 * variables des connecteurs plugins (`GOOGLE_OAUTH_*`, `GITHUB_APP_*`, etc.).
 * Pour Vercel, il s'agit de « Sign in with Vercel » (OAuth/OIDC) et non du
 * flux d'installation Marketplace.
 */

export type AuthOAuthProviderSpec = {
  allowedHosts: readonly string[];
  authorizeUrl: string;
  clientId: string;
  clientSecret: string;
  extraAuthParams?: Readonly<Record<string, string>>;
  id: AuthOAuthProviderId;
  scopes: readonly string[];
  tokenAuthMethod: "basic" | "body";
  /** Format du corps de la requête d'échange de jeton (Notion exige JSON). */
  tokenBodyFormat?: "form" | "json";
  tokenUrl: string;
  usePkce: boolean;
};

type StaticProviderConfig = Omit<
  AuthOAuthProviderSpec,
  "clientId" | "clientSecret"
> & {
  envClientId: string;
  envClientSecret: string;
};

const PROVIDER_CONFIGS: Readonly<
  Record<AuthOAuthProviderId, StaticProviderConfig>
> = {
  discord: {
    allowedHosts: ["discord.com"],
    authorizeUrl: "https://discord.com/api/oauth2/authorize",
    envClientId: "AUTH_DISCORD_CLIENT_ID",
    envClientSecret: "AUTH_DISCORD_CLIENT_SECRET",
    id: "discord",
    scopes: ["identify", "email"],
    tokenAuthMethod: "body",
    tokenUrl: "https://discord.com/api/oauth2/token",
    usePkce: true,
  },
  github: {
    allowedHosts: ["github.com"],
    authorizeUrl: "https://github.com/login/oauth/authorize",
    envClientId: "AUTH_GITHUB_CLIENT_ID",
    envClientSecret: "AUTH_GITHUB_CLIENT_SECRET",
    id: "github",
    scopes: ["read:user", "user:email"],
    tokenAuthMethod: "body",
    tokenUrl: "https://github.com/login/oauth/access_token",
    usePkce: true,
  },
  google: {
    allowedHosts: ["oauth2.googleapis.com", "accounts.google.com"],
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    envClientId: "AUTH_GOOGLE_CLIENT_ID",
    envClientSecret: "AUTH_GOOGLE_CLIENT_SECRET",
    extraAuthParams: {
      prompt: "select_account",
    },
    id: "google",
    scopes: ["openid", "email", "profile"],
    tokenAuthMethod: "body",
    tokenUrl: "https://oauth2.googleapis.com/token",
    usePkce: true,
  },
  notion: {
    allowedHosts: ["api.notion.com"],
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    envClientId: "AUTH_NOTION_CLIENT_ID",
    envClientSecret: "AUTH_NOTION_CLIENT_SECRET",
    extraAuthParams: {
      owner: "user",
    },
    id: "notion",
    // Les capacités (dont la lecture de l'e-mail utilisateur) se déclarent
    // dans le portail développeur Notion, pas via le paramètre `scope`.
    scopes: [],
    tokenAuthMethod: "basic",
    tokenBodyFormat: "json",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    usePkce: false,
  },
  vercel: {
    allowedHosts: ["vercel.com", "api.vercel.com"],
    authorizeUrl: "https://vercel.com/oauth/authorize",
    envClientId: "AUTH_VERCEL_CLIENT_ID",
    envClientSecret: "AUTH_VERCEL_CLIENT_SECRET",
    id: "vercel",
    scopes: ["openid", "profile", "email"],
    tokenAuthMethod: "body",
    tokenUrl: "https://api.vercel.com/login/oauth/token",
    usePkce: true,
  },
};

export function getAuthOAuthProviderSpec(
  provider: AuthOAuthProviderId
): AuthOAuthProviderSpec | null {
  const cfg = PROVIDER_CONFIGS[provider];
  const clientId = readEnv(cfg.envClientId);
  const clientSecret = readEnv(cfg.envClientSecret);
  if (!(clientId && clientSecret)) {
    return null;
  }
  return {
    allowedHosts: cfg.allowedHosts,
    authorizeUrl: cfg.authorizeUrl,
    clientId,
    clientSecret,
    extraAuthParams: cfg.extraAuthParams,
    id: cfg.id,
    scopes: cfg.scopes,
    tokenAuthMethod: cfg.tokenAuthMethod,
    tokenBodyFormat: cfg.tokenBodyFormat,
    tokenUrl: cfg.tokenUrl,
    usePkce: cfg.usePkce,
  };
}

/** Retourne uniquement la liste des identifiants configurés (aucun secret). */
export function listConfiguredAuthOAuthProviders(): AuthOAuthProviderId[] {
  return AUTH_OAUTH_PROVIDER_IDS.filter(
    (id) => getAuthOAuthProviderSpec(id) !== null
  );
}
