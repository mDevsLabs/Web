import "server-only";

import { and, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { connectorSyncState } from "@/lib/db/schema";
import { redactMcpText } from "@/lib/mcp/redaction";
import {
  type ConnectorErrorCode,
  translateHttpStatusToConnectorError,
} from "./errors";

/**
 * Résilience des connecteurs : respect de `Retry-After`, backoff exponentiel
 * borné et persistance discrète de l'état de limitation dans `ConnectorSyncState`.
 */

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(Math.round(asSeconds * 1000), 60 * 60 * 1000);
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    return Math.min(Math.max(0, asDate - Date.now()), 60 * 60 * 1000);
  }
  return null;
}

export function computeBackoffMs(attempt: number, baseMs = 800): number {
  const safeAttempt = Math.max(0, Math.min(attempt, 6));
  const raw = baseMs * 2 ** safeAttempt;
  return Math.min(raw, 30_000);
}

export async function recordConnectorRateLimit(params: {
  provider: string;
  retryAfterMs: number;
  service: string;
  userId: string;
}): Promise<void> {
  const until = new Date(
    Date.now() + Math.min(Math.max(params.retryAfterMs, 1000), 60 * 60 * 1000)
  );
  const db = await dbReady();
  await db
    .insert(connectorSyncState)
    .values({
      lastError: "Limite de débit du fournisseur atteinte temporairement.",
      provider: params.provider,
      rateLimitedUntil: until,
      service: params.service,
      status: "rate_limited",
      updatedAt: new Date(),
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        lastError: "Limite de débit du fournisseur atteinte temporairement.",
        rateLimitedUntil: until,
        status: "rate_limited",
        updatedAt: new Date(),
      },
      target: [
        connectorSyncState.userId,
        connectorSyncState.provider,
        connectorSyncState.service,
      ],
    })
    .catch(() => {});
}

export async function getConnectorRateLimitUntil(params: {
  provider: string;
  service: string;
  userId: string;
}): Promise<Date | null> {
  const db = await dbReady();
  const [row] = await db
    .select({ rateLimitedUntil: connectorSyncState.rateLimitedUntil })
    .from(connectorSyncState)
    .where(
      and(
        eq(connectorSyncState.userId, params.userId),
        eq(connectorSyncState.provider, params.provider),
        eq(connectorSyncState.service, params.service)
      )
    )
    .limit(1)
    .catch(() => []);
  if (!row?.rateLimitedUntil) {
    return null;
  }
  return row.rateLimitedUntil.getTime() > Date.now()
    ? row.rateLimitedUntil
    : null;
}

export type SafeConnectorResult<T> =
  | { data: T; ok: true }
  | {
      code: ConnectorErrorCode;
      error: string;
      ok: false;
      retryAfterMs?: number;
    };

export async function runWithConnectorBackoff<T>(params: {
  fn: (attempt: number) => Promise<Response>;
  label: string;
  maxRetries?: number;
  parse: (response: Response) => Promise<T>;
  provider: string;
  service: string;
  userId: string;
}): Promise<SafeConnectorResult<T>> {
  const activeLimit = await getConnectorRateLimitUntil({
    provider: params.provider,
    service: params.service,
    userId: params.userId,
  });
  if (activeLimit) {
    const retryAfterMs = Math.max(1000, activeLimit.getTime() - Date.now());
    const translated = translateHttpStatusToConnectorError(
      429,
      params.label,
      String(Math.ceil(retryAfterMs / 1000))
    );
    return {
      code: translated.code,
      error: translated.message,
      ok: false,
      retryAfterMs,
    };
  }

  const maxRetries = Math.min(Math.max(params.maxRetries ?? 2, 0), 3);
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await params.fn(attempt);
      if (response.ok) {
        const data = await params.parse(response);
        return { data, ok: true };
      }

      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
      if (response.status === 429) {
        await recordConnectorRateLimit({
          provider: params.provider,
          retryAfterMs: retryAfterMs ?? 60_000,
          service: params.service,
          userId: params.userId,
        });
      }

      const canRetry =
        attempt < maxRetries &&
        (response.status === 429 || response.status >= 500) &&
        (retryAfterMs === null || retryAfterMs <= 5000);
      if (canRetry) {
        const delay = retryAfterMs ?? computeBackoffMs(attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      const translated = translateHttpStatusToConnectorError(
        response.status,
        params.label,
        retryAfterHeader
      );
      return {
        code: translated.code,
        error: translated.message,
        ok: false,
        ...(retryAfterMs === null ? {} : { retryAfterMs }),
      };
    } catch (error) {
      if (attempt < maxRetries) {
        await new Promise((resolve) =>
          setTimeout(resolve, computeBackoffMs(attempt))
        );
        continue;
      }
      return {
        code: "upstream_unavailable",
        error: `${params.label} est momentanément injoignable (${redactMcpText(
          error instanceof Error ? error.message : "erreur réseau",
          120
        )}).`,
        ok: false,
      };
    }
  }

  return {
    code: "upstream_unavailable",
    error: `${params.label} est momentanément indisponible.`,
    ok: false,
  };
}
