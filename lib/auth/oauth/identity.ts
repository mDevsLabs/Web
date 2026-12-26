import "server-only";

import { NOTION_API_VERSION } from "@/lib/integrations/providers";
import { safeFetchText } from "@/lib/web/safe-fetch";
import type { AuthOAuthProviderId } from "./providers";

export type ResolvedAuthOAuthIdentity = {
  email: string | null;
  emailVerified: boolean;
  label: string;
  providerAccountId: string;
};

function cleanString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeEmail(value: unknown): string | null {
  const raw = cleanString(value);
  return raw ? raw.toLowerCase() : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function fetchJsonBearer(
  url: string,
  accessToken: string,
  extraHeaders: Record<string, string> = {}
): Promise<unknown | null> {
  const origin = new URL(url).origin;
  const response = await safeFetchText(url, {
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
  if (!response.ok) {
    return null;
  }
  try {
    return JSON.parse(response.text) as unknown;
  } catch {
    return null;
  }
}

async function resolveGoogleIdentity(
  accessToken: string
): Promise<ResolvedAuthOAuthIdentity | null> {
  const data = asRecord(
    await fetchJsonBearer(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      accessToken
    )
  );
  const sub = cleanString(data?.sub);
  if (!sub) {
    return null;
  }
  const email = normalizeEmail(data?.email);
  return {
    email,
    emailVerified: Boolean(email && data?.email_verified === true),
    label: cleanString(data?.name) ?? email ?? "Compte Google",
    providerAccountId: sub,
  };
}

async function resolveGitHubIdentity(
  accessToken: string
): Promise<ResolvedAuthOAuthIdentity | null> {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "mAI-Web/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const [userRaw, emailsRaw] = await Promise.all([
    fetchJsonBearer("https://api.github.com/user", accessToken, headers),
    fetchJsonBearer("https://api.github.com/user/emails", accessToken, headers),
  ]);
  const user = asRecord(userRaw);
  const id = user?.id;
  const providerAccountId =
    typeof id === "number" && Number.isFinite(id)
      ? String(id)
      : cleanString(id);
  if (!providerAccountId) {
    return null;
  }

  // Ne jamais faire confiance à `/user.email` seul : seul `/user/emails`
  // garantit `verified === true` côté GitHub.
  let email: string | null = null;
  let emailVerified = false;
  if (Array.isArray(emailsRaw)) {
    const entries = emailsRaw
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => item !== null);
    const verifiedPrimary = entries.find(
      (item) => item.primary === true && item.verified === true
    );
    const anyVerified = entries.find((item) => item.verified === true);
    const chosen = verifiedPrimary ?? anyVerified;
    const chosenEmail = normalizeEmail(chosen?.email);
    if (chosenEmail) {
      email = chosenEmail;
      emailVerified = true;
    }
  }

  return {
    email,
    emailVerified,
    label:
      cleanString(user?.login) ?? cleanString(user?.name) ?? "Compte GitHub",
    providerAccountId,
  };
}

async function resolveDiscordIdentity(
  accessToken: string
): Promise<ResolvedAuthOAuthIdentity | null> {
  const data = asRecord(
    await fetchJsonBearer(
      "https://discord.com/api/v10/users/@me",
      accessToken,
      {
        "User-Agent": "mAI-Web/1.0",
      }
    )
  );
  const id = cleanString(data?.id);
  if (!id) {
    return null;
  }
  const email = normalizeEmail(data?.email);
  return {
    email,
    emailVerified: Boolean(email && data?.verified === true),
    label:
      cleanString(data?.global_name) ??
      cleanString(data?.username) ??
      "Compte Discord",
    providerAccountId: id,
  };
}

function parseNotionUserRecord(
  userRecord: Record<string, unknown> | null
): ResolvedAuthOAuthIdentity | null {
  if (!userRecord || userRecord.type === "bot") {
    return null;
  }
  const id = cleanString(userRecord.id);
  if (!id) {
    return null;
  }
  const person = asRecord(userRecord.person);
  const email = normalizeEmail(person?.email);
  // Fail-closed : sans booléen explicite `email_verified === true`, on ne
  // procède à aucune liaison automatique par e-mail.
  const emailVerified = Boolean(email && person?.email_verified === true);
  return {
    email,
    emailVerified,
    label: cleanString(userRecord.name) ?? email ?? "Compte Notion",
    providerAccountId: id,
  };
}

async function resolveNotionIdentity(
  accessToken: string,
  rawPayload: Record<string, unknown>
): Promise<ResolvedAuthOAuthIdentity | null> {
  const owner = asRecord(rawPayload.owner);
  const ownerUser = asRecord(owner?.user);
  const fromToken = parseNotionUserRecord(ownerUser);
  if (fromToken?.email) {
    return fromToken;
  }

  // `/v1/users/me` retourne un objet `bot` dont le propriétaire personne vit
  // sous `bot.owner.user` : ne jamais lier le `bot_id` comme identité compte.
  const me = asRecord(
    await fetchJsonBearer("https://api.notion.com/v1/users/me", accessToken, {
      "Notion-Version": NOTION_API_VERSION,
    })
  );
  const botObj = asRecord(me?.bot);
  const botOwner = asRecord(botObj?.owner);
  const botOwnerUser = asRecord(botOwner?.user);
  const fromMe =
    parseNotionUserRecord(botOwnerUser) ?? parseNotionUserRecord(me);
  if (fromMe?.email) {
    return fromMe;
  }
  return fromToken ?? fromMe;
}

async function resolveVercelIdentity(
  accessToken: string
): Promise<ResolvedAuthOAuthIdentity | null> {
  const data = asRecord(
    await fetchJsonBearer(
      "https://api.vercel.com/login/oauth/userinfo",
      accessToken
    )
  );
  const sub = cleanString(data?.sub);
  if (!sub) {
    return null;
  }
  const email = normalizeEmail(data?.email);
  return {
    email,
    emailVerified: Boolean(email && data?.email_verified === true),
    label:
      cleanString(data?.name) ??
      cleanString(data?.preferred_username) ??
      email ??
      "Compte Vercel",
    providerAccountId: sub,
  };
}

export async function resolveAuthOAuthIdentity(params: {
  accessToken: string;
  provider: AuthOAuthProviderId;
  rawPayload: Record<string, unknown>;
}): Promise<ResolvedAuthOAuthIdentity | null> {
  switch (params.provider) {
    case "google":
      return resolveGoogleIdentity(params.accessToken);
    case "github":
      return resolveGitHubIdentity(params.accessToken);
    case "discord":
      return resolveDiscordIdentity(params.accessToken);
    case "notion":
      return resolveNotionIdentity(params.accessToken, params.rawPayload);
    case "vercel":
      return resolveVercelIdentity(params.accessToken);
  }
}
