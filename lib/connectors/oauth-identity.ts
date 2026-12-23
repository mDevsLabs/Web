import "server-only";

import type { AccountIdentity } from "@/lib/integrations/account";
import { safeFetchText } from "@/lib/web/safe-fetch";

/**
 * Résolution d'identité OAuth (en-tête `Bearer`) pour les connecteurs dont
 * l'authentification par jeton statique diffère ou n'existe pas :
 *  - Discord : le jeton statique utilise `Bot`, alors qu'OAuth utilise `Bearer`.
 *  - Cloudflare : `userinfo` OAuth dédié, avec repli sur `tokens/verify`.
 *  - Canva : OAuth uniquement (`users/me` + `users/me/profile`).
 */

async function fetchJsonBearer(
  url: string,
  accessToken: string,
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, unknown> | null> {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }
  const res = await safeFetchText(url, {
    allowedProtocols: ["https:"],
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...extraHeaders,
    },
    maxBytes: 64_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 10_000,
    tokenOriginAllowlist: [origin],
  });
  if (!res.ok) {
    return null;
  }
  try {
    const parsed = JSON.parse(res.text) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function resolveSpecialOAuthIdentity(params: {
  accessToken: string;
  provider: string;
}): Promise<AccountIdentity | null> {
  if (params.provider === "discord") {
    const data = await fetchJsonBearer(
      "https://discord.com/api/v10/users/@me",
      params.accessToken,
      { "User-Agent": "mAI (https://mai.example, 1.0)" }
    );
    const id = str(data?.id);
    if (!id) return null;
    return {
      accountEmail: str(data?.email),
      accountLabel: str(data?.global_name) ?? str(data?.username) ?? "Discord",
      providerAccountId: id,
    };
  }

  if (params.provider === "cloudflare") {
    const userinfo = await fetchJsonBearer(
      "https://dash.cloudflare.com/oauth2/userinfo",
      params.accessToken
    );
    const sub = str(userinfo?.sub);
    if (sub) {
      const email = str(userinfo?.email);
      return {
        accountEmail: email,
        accountLabel: str(userinfo?.name) ?? email ?? "Compte Cloudflare",
        providerAccountId: sub,
      };
    }
    const verify = await fetchJsonBearer(
      "https://api.cloudflare.com/client/v4/user/tokens/verify",
      params.accessToken
    );
    const result = verify?.result as Record<string, unknown> | undefined;
    const tokenId = str(result?.id);
    if (!tokenId) return null;
    return {
      accountEmail: null,
      accountLabel: "Compte Cloudflare",
      providerAccountId: tokenId,
    };
  }

  if (params.provider === "canva") {
    const [me, profile] = await Promise.all([
      fetchJsonBearer(
        "https://api.canva.com/rest/v1/users/me",
        params.accessToken
      ),
      fetchJsonBearer(
        "https://api.canva.com/rest/v1/users/me/profile",
        params.accessToken
      ),
    ]);
    const teamUser = me?.team_user as Record<string, unknown> | undefined;
    const userId = str(teamUser?.user_id);
    const profileObj = profile?.profile as Record<string, unknown> | undefined;
    const displayName = str(profileObj?.display_name);
    if (!(userId || displayName)) return null;
    return {
      accountEmail: null,
      accountLabel: displayName ?? "Compte Canva",
      providerAccountId: userId ?? `canva:${displayName}`,
    };
  }

  if (params.provider === "supabase") {
    const profile = await fetchJsonBearer(
      "https://api.supabase.com/v1/profile",
      params.accessToken
    );
    const profileId = str(profile?.gotrue_id) ?? str(profile?.id);
    if (profileId) {
      const email = str(profile?.primary_email) ?? str(profile?.email);
      return {
        accountEmail: email,
        accountLabel: str(profile?.username) ?? email ?? "Compte Supabase",
        providerAccountId: profileId,
      };
    }
    // Repli pour une OAuth App scopée à une organisation sans endpoint profil.
    const orgsRes = await safeFetchText(
      "https://api.supabase.com/v1/organizations",
      {
        allowedProtocols: ["https:"],
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${params.accessToken}`,
        },
        maxBytes: 64_000,
        maxRedirects: 0,
        method: "GET",
        timeoutMs: 10_000,
        tokenOriginAllowlist: ["https://api.supabase.com"],
      }
    );
    if (orgsRes.ok) {
      try {
        const list = JSON.parse(orgsRes.text) as Record<string, unknown>[];
        const first = Array.isArray(list) ? list[0] : undefined;
        const orgId = str(first?.id) ?? str(first?.slug);
        if (orgId) {
          return {
            accountEmail: null,
            accountLabel: str(first?.name) ?? orgId,
            providerAccountId: `org:${orgId}`,
          };
        }
      } catch {
        // Ignoré : repli sur null
      }
    }
    return null;
  }

  if (params.provider === "todoist") {
    const syncRes = await safeFetchText(
      "https://api.todoist.com/sync/v9/sync",
      {
        allowedProtocols: ["https:"],
        body: new URLSearchParams({
          resource_types: '["user"]',
          sync_token: "*",
        }).toString(),
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${params.accessToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        maxBytes: 64_000,
        maxRedirects: 0,
        method: "POST",
        timeoutMs: 10_000,
        tokenOriginAllowlist: ["https://api.todoist.com"],
      }
    );
    if (syncRes.ok) {
      try {
        const parsed = JSON.parse(syncRes.text) as {
          user?: Record<string, unknown>;
        };
        const user = parsed.user;
        const userId =
          typeof user?.id === "string" || typeof user?.id === "number"
            ? String(user.id)
            : null;
        if (userId) {
          const email = str(user?.email);
          return {
            accountEmail: email,
            accountLabel: str(user?.full_name) ?? email ?? "Compte Todoist",
            providerAccountId: userId,
          };
        }
      } catch {
        // Repli ci-dessous
      }
    }
    const projectsRes = await safeFetchText(
      "https://api.todoist.com/rest/v2/projects",
      {
        allowedProtocols: ["https:"],
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${params.accessToken}`,
        },
        maxBytes: 64_000,
        maxRedirects: 0,
        method: "GET",
        timeoutMs: 10_000,
        tokenOriginAllowlist: ["https://api.todoist.com"],
      }
    );
    if (projectsRes.ok) {
      return {
        accountEmail: null,
        accountLabel: "Compte Todoist",
        providerAccountId: "todoist",
      };
    }
    return null;
  }

  if (params.provider === "huggingface") {
    const whoami = await fetchJsonBearer(
      "https://huggingface.co/api/whoami-v2",
      params.accessToken
    );
    const id = str(whoami?.id) ?? str(whoami?.name);
    if (id) {
      const email = str(whoami?.email);
      return {
        accountEmail: email,
        accountLabel:
          str(whoami?.fullname) ?? str(whoami?.name) ?? email ?? "Hugging Face",
        providerAccountId: id,
      };
    }
    const userinfo = await fetchJsonBearer(
      "https://huggingface.co/oauth/userinfo",
      params.accessToken
    );
    const sub = str(userinfo?.sub);
    if (sub) {
      const email = str(userinfo?.email);
      return {
        accountEmail: email,
        accountLabel:
          str(userinfo?.name) ??
          str(userinfo?.preferred_username) ??
          email ??
          "Hugging Face",
        providerAccountId: sub,
      };
    }
    return null;
  }

  return null;
}
