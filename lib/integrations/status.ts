import "server-only";

import { eq } from "drizzle-orm";
import { isConnectorOAuthConfigured } from "@/lib/connectors/provider-oauth-config";
import { getConnectorDefinition } from "@/lib/connectors/registry";
import { dbReady } from "@/lib/db/queries/connection";
import {
  connectorSyncState,
  type IntegrationConnection,
} from "@/lib/db/schema";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import {
  getIntegrationProvider,
  INTEGRATION_PROVIDERS,
  type IntegrationDescriptor,
  type IntegrationProviderId,
} from "./providers";
import { listActiveConnections } from "./repository";

/**
 * Projection sûre des connexions, destinée à l'interface (onglet Plugins, menu
 * `@`, sélecteur Deep Research). Elle ne renvoie jamais un jeton, chiffré ou non.
 */

export type IntegrationAccountSummary = {
  accountEmail: string | null;
  accountLabel: string | null;
  authKind: string;
  displayAlias: string | null;
  enabledServices: string[];
  expiresAt: string | null;
  id: string;
  isPrimary: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  needsReconnect: boolean;
  scopes: string[];
};

export type IntegrationStatus = {
  accountEmail: string | null;
  accountLabel: string | null;
  accounts: IntegrationAccountSummary[];
  authKind?: string;
  canWrite: boolean;
  configured: boolean;
  connected: boolean;
  displayAlias?: string | null;
  enabledServices?: string[];
  expiresAt: string | null;
  fallbackTokenAvailable?: boolean;
  installationId?: string | null;
  lastSyncAt?: string | null;
  lastSyncError?: string | null;
  missingEnv: string[];
  needsReconnect: boolean;
  oauthConfigured?: boolean;
  pluginId: string;
  provider: IntegrationProviderId;
  rateLimitedUntil?: string | null;
  scopes: string[];
  supportsOAuth?: boolean;
  syncItemCount?: number;
  syncStatus?: string;
  vaultConfigured: boolean;
  warnings: string[];
};

function parseScopes(raw: string | null | undefined): string[] {
  if (!raw?.trim()) {
    return [];
  }
  return [
    ...new Set(
      raw
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
    ),
  ];
}

function projectAccount(row: IntegrationConnection): IntegrationAccountSummary {
  const expiresAt = row.expiresAt ?? null;
  const expired = expiresAt ? expiresAt.getTime() < Date.now() : false;
  const needsReconnect = Boolean(
    row.needsReconnect || (expired && !row.refreshToken)
  );
  return {
    accountEmail: row.accountEmail ?? null,
    accountLabel: row.accountLabel ?? null,
    authKind: row.authKind ?? "token",
    displayAlias: row.displayAlias ?? null,
    enabledServices: Array.isArray(row.enabledServices)
      ? row.enabledServices
      : [],
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    id: row.id,
    isPrimary: Boolean(row.isPrimary),
    lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
    lastSyncError: row.lastSyncError ?? null,
    needsReconnect,
    scopes: parseScopes(row.scopes),
  };
}

function project(
  descriptor: IntegrationDescriptor,
  providerRows: IntegrationConnection[],
  syncRow?: {
    itemCount: number;
    lastError: string | null;
    lastRunAt: Date | null;
    rateLimitedUntil: Date | null;
    status: string;
  }
): IntegrationStatus {
  const row = providerRows.find((r) => r.isPrimary) ?? providerRows[0];
  const accounts = providerRows.map(projectAccount);
  const expiresAt = row?.expiresAt ?? null;
  const expired = expiresAt ? expiresAt.getTime() < Date.now() : false;
  const def = getConnectorDefinition(descriptor.id);
  const supportsOAuth = def
    ? def.authModes.includes("oauth") || def.authModes.includes("github_app")
    : false;
  const oauthConfigured = def ? isConnectorOAuthConfigured(def.id) : false;
  const fallbackTokenAvailable = def ? def.authModes.includes("token") : true;
  const needsReconnect = Boolean(
    row?.needsReconnect || (expired && !row?.refreshToken)
  );
  const warnings: string[] = [];
  if (needsReconnect) {
    warnings.push("Reconnexion requise pour rétablir l'accès.");
  }
  if (
    syncRow?.rateLimitedUntil &&
    syncRow.rateLimitedUntil.getTime() > Date.now()
  ) {
    warnings.push("Limite temporaire de requêtes du fournisseur atteinte.");
  }
  return {
    accountEmail: row?.accountEmail ?? null,
    accountLabel: row?.displayAlias ?? row?.accountLabel ?? null,
    accounts,
    authKind: row?.authKind ?? "token",
    canWrite: Boolean(row && !needsReconnect),
    configured: oauthConfigured || fallbackTokenAvailable,
    connected: providerRows.length > 0,
    displayAlias: row?.displayAlias ?? null,
    enabledServices: Array.isArray(row?.enabledServices)
      ? row.enabledServices
      : [],
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    fallbackTokenAvailable,
    installationId: row?.installationId ?? null,
    lastSyncAt: (row?.lastSyncAt ?? syncRow?.lastRunAt)?.toISOString() ?? null,
    lastSyncError: row?.lastSyncError ?? syncRow?.lastError ?? null,
    missingEnv: [],
    needsReconnect,
    oauthConfigured,
    pluginId: descriptor.pluginId,
    provider: descriptor.id,
    rateLimitedUntil: syncRow?.rateLimitedUntil?.toISOString() ?? null,
    scopes: parseScopes(row?.scopes),
    supportsOAuth,
    syncItemCount: syncRow?.itemCount ?? 0,
    syncStatus: syncRow?.status ?? "idle",
    vaultConfigured: isEncryptionConfigured(),
    warnings,
  };
}

export async function listIntegrationStatuses(params: {
  userId: string;
}): Promise<IntegrationStatus[]> {
  const [rows, syncRows] = await Promise.all([
    listActiveConnections({ userId: params.userId }),
    dbReady()
      .then((db) =>
        db
          .select({
            itemCount: connectorSyncState.itemCount,
            lastError: connectorSyncState.lastError,
            lastRunAt: connectorSyncState.lastRunAt,
            provider: connectorSyncState.provider,
            rateLimitedUntil: connectorSyncState.rateLimitedUntil,
            status: connectorSyncState.status,
          })
          .from(connectorSyncState)
          .where(eq(connectorSyncState.userId, params.userId))
      )
      .catch(() => []),
  ]);

  const syncByProvider = new Map<
    string,
    {
      itemCount: number;
      lastError: string | null;
      lastRunAt: Date | null;
      rateLimitedUntil: Date | null;
      status: string;
    }
  >();
  for (const s of syncRows) {
    const prev = syncByProvider.get(s.provider);
    if (prev) {
      syncByProvider.set(s.provider, {
        itemCount: prev.itemCount + s.itemCount,
        lastError: prev.lastError ?? s.lastError,
        lastRunAt:
          prev.lastRunAt && s.lastRunAt
            ? prev.lastRunAt > s.lastRunAt
              ? prev.lastRunAt
              : s.lastRunAt
            : (prev.lastRunAt ?? s.lastRunAt),
        rateLimitedUntil:
          prev.rateLimitedUntil && s.rateLimitedUntil
            ? prev.rateLimitedUntil > s.rateLimitedUntil
              ? prev.rateLimitedUntil
              : s.rateLimitedUntil
            : (prev.rateLimitedUntil ?? s.rateLimitedUntil),
        status:
          prev.status === "rate_limited" || s.status === "rate_limited"
            ? "rate_limited"
            : prev.status === "error" || s.status === "error"
              ? "error"
              : prev.status,
      });
    } else {
      syncByProvider.set(s.provider, {
        itemCount: s.itemCount,
        lastError: s.lastError,
        lastRunAt: s.lastRunAt,
        rateLimitedUntil: s.rateLimitedUntil,
        status: s.status,
      });
    }
  }

  return INTEGRATION_PROVIDERS.map((descriptor) =>
    project(
      descriptor,
      rows.filter((row) => row.provider === descriptor.id),
      syncByProvider.get(descriptor.id)
    )
  );
}

export async function getIntegrationStatus(params: {
  provider: IntegrationProviderId;
  userId: string;
}): Promise<IntegrationStatus | null> {
  const descriptor = getIntegrationProvider(params.provider);
  if (!descriptor) {
    return null;
  }
  const all = await listIntegrationStatuses({ userId: params.userId });
  return all.find((item) => item.provider === descriptor.id) ?? null;
}
