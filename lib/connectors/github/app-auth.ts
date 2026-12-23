import "server-only";

import { createSign } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getRedisClient } from "@/lib/cache/redis-client";
import { dbReady } from "@/lib/db/queries/connection";
import { integrationConnection } from "@/lib/db/schema";
import { safeFetchText } from "@/lib/web/safe-fetch";

/**
 * Authentification GitHub App (installation « Tous les dépôts » pré-sélectionnée).
 *
 * Signe un JWT court terme (10 min) avec `GITHUB_APP_PRIVATE_KEY` pour échanger
 * un jeton d'installation éphémère (1 h, mis en cache Redis 45 min, jamais
 * stocké en clair en base ni exposé au client).
 */

export function isGitHubAppConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_APP_ID?.trim() &&
      process.env.GITHUB_APP_SLUG?.trim() &&
      process.env.GITHUB_APP_PRIVATE_KEY?.trim()
  );
}

export function getGitHubAppInstallUrl(state?: string): string | null {
  const slug = process.env.GITHUB_APP_SLUG?.trim();
  if (!slug) {
    return null;
  }
  const url = new URL(
    `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`
  );
  if (state) {
    url.searchParams.set("state", state);
  }
  return url.toString();
}

function base64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function createGitHubAppJwt(): string | null {
  const appId = process.env.GITHUB_APP_ID?.trim();
  const rawKey = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (!(appId && rawKey)) {
    return null;
  }
  const privateKey = rawKey.replaceAll("\\n", "\n");
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      exp: now + 9 * 60,
      iat: now - 60,
      iss: appId,
    })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  const signature = base64Url(signer.sign(privateKey));
  return `${header}.${payload}.${signature}`;
}

export async function getGitHubInstallationAccessToken(
  installationId: string
): Promise<{
  expiresAt: string | null;
  repositorySelection: "all" | "selected" | null;
  token: string;
} | null> {
  if (!/^\d+$/.test(installationId.trim())) {
    return null;
  }
  const cacheKey = `mai:gh:inst:${installationId}`;
  const redis = await getRedisClient().catch(() => null);
  if (redis) {
    const cached = await redis.get(cacheKey).catch(() => null);
    if (cached) {
      try {
        return JSON.parse(cached) as {
          expiresAt: string | null;
          repositorySelection: "all" | "selected" | null;
          token: string;
        };
      } catch {
        // Ignore un cache illisible.
      }
    }
  }

  const jwt = createGitHubAppJwt();
  if (!jwt) {
    return null;
  }

  const response = await safeFetchText(
    `https://api.github.com/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
    {
      allowedProtocols: ["https:"],
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${jwt}`,
        "User-Agent": "mAI-Web/1.0",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      maxBytes: 64_000,
      maxRedirects: 0,
      method: "POST",
      timeoutMs: 10_000,
      tokenOriginAllowlist: ["https://api.github.com"],
    }
  );
  if (!response.ok) {
    return null;
  }
  try {
    const parsed = JSON.parse(response.text) as {
      expires_at?: string;
      repository_selection?: string;
      token?: string;
    };
    if (!parsed.token) {
      return null;
    }
    const bundle: {
      expiresAt: string | null;
      repositorySelection: "all" | "selected" | null;
      token: string;
    } = {
      expiresAt: parsed.expires_at ?? null,
      repositorySelection:
        parsed.repository_selection === "all" ||
        parsed.repository_selection === "selected"
          ? parsed.repository_selection
          : null,
      token: parsed.token,
    };
    if (redis) {
      await redis
        .set(cacheKey, JSON.stringify(bundle), { EX: 45 * 60 })
        .catch(() => {});
    }
    return bundle;
  } catch {
    return null;
  }
}

export async function fetchGitHubInstallationDetails(
  installationId: string
): Promise<{
  accountLogin: string | null;
  repositorySelection: "all" | "selected";
} | null> {
  const jwt = createGitHubAppJwt();
  if (!(jwt && /^\d+$/.test(installationId.trim()))) {
    return null;
  }
  const response = await safeFetchText(
    `https://api.github.com/app/installations/${encodeURIComponent(installationId)}`,
    {
      allowedProtocols: ["https:"],
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${jwt}`,
        "User-Agent": "mAI-Web/1.0",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      maxBytes: 64_000,
      maxRedirects: 0,
      method: "GET",
      timeoutMs: 10_000,
      tokenOriginAllowlist: ["https://api.github.com"],
    }
  );
  if (!response.ok) {
    return null;
  }
  try {
    const parsed = JSON.parse(response.text) as {
      account?: { login?: string };
      repository_selection?: string;
    };
    return {
      accountLogin: parsed.account?.login ?? null,
      repositorySelection:
        parsed.repository_selection === "selected" ? "selected" : "all",
    };
  } catch {
    return null;
  }
}

export async function revokeGitHubInstallationCache(
  installationId: string
): Promise<void> {
  const redis = await getRedisClient().catch(() => null);
  if (redis) {
    await redis.del(`mai:gh:inst:${installationId}`).catch(() => {});
  }
}

export async function findUsersByGitHubInstallationId(
  installationId: string
): Promise<Array<{ id: string; userId: string }>> {
  const db = await dbReady();
  return db
    .select({
      id: integrationConnection.id,
      userId: integrationConnection.userId,
    })
    .from(integrationConnection)
    .where(
      and(
        eq(integrationConnection.provider, "github"),
        eq(integrationConnection.installationId, installationId)
      )
    );
}
