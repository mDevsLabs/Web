import "server-only";

import { getPluginInstallationsByUserId } from "@/lib/db/queries";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import { listActiveConnections } from "@/lib/integrations/repository";
import type { TokenFieldSpec } from "@/lib/integrations/token-fields";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import {
  getCategoryLabel,
  indexInstallationsByCanonicalId,
  PLUGIN_CATEGORIES,
  PLUGIN_MANIFEST_LIST,
} from "@/lib/plugins/core/catalog";
import type {
  PluginCategory,
  PluginPermissions,
  PluginToolSummary,
} from "@/lib/plugins/core/types";
import type { UserPluginView } from "@/lib/plugins/core/user-plugin-input";
import { listUserPlugins } from "@/lib/plugins/core/user-plugin-store";

export type CodePluginIntegrationMeta = {
  accountCount?: number;
  accountLabel: string | null;
  authMode: "token" | "oauth" | "github_app";
  connected: boolean;
  fields: readonly TokenFieldSpec[];
  helpUrl: string;
  label: string;
  modePermissions: {
    agent: "read_and_approved_write";
    chat: "read_only";
    may: "configured_categories";
    plan: "read_only";
  };
  needsReconnect: boolean;
  placeholder: string;
  providerId: string;
  scopes: string[];
  webOnlyAuth: boolean;
  webUrl: string;
};

export type CodePluginCatalogItem = {
  author: string;
  category: string;
  categoryLabel: string;
  description: string;
  enabled: boolean;
  id: string;
  installed: boolean;
  installedVersion: string | null;
  integration: CodePluginIntegrationMeta | null;
  minTier?: string;
  name: string;
  permissions: PluginPermissions;
  tags: string[];
  tools: PluginToolSummary[];
  version: string;
};

export type CodePluginCategory = PluginCategory & {
  name: string;
};

export type CodePluginsSnapshot = {
  categories: CodePluginCategory[];
  catalog: CodePluginCatalogItem[];
  personal: UserPluginView[];
  vaultConfigured: boolean;
};

/**
 * Construit l'état complet des plugins `lib/plugins` pour mAI Code :
 * - catalogue natif complet (`PLUGIN_MANIFEST_LIST`) avec statut d'installation/activation
 *   et métadonnées de connexion (jeton personnel sans exposer aucun secret) ;
 * - plugins personnels (`userPlugin`, OAuth ou MCP) ;
 * - catégories métier et disponibilité du coffre `MCP_ENCRYPTION_KEY`.
 */
export async function buildCodePluginsSnapshot(
  userId: string
): Promise<CodePluginsSnapshot> {
  const [installations, personal, connections] = await Promise.all([
    getPluginInstallationsByUserId({ userId }),
    listUserPlugins(userId),
    listActiveConnections({ userId }).catch(() => []),
  ]);

  const installById = indexInstallationsByCanonicalId(
    installations.map((i) => ({
      isEnabled: i.isEnabled,
      pluginId: i.pluginId,
      version: i.version,
    }))
  );
  const connByProvider = new Map<string, (typeof connections)[number]>();
  const connCountByProvider = new Map<string, number>();
  for (const row of connections) {
    connCountByProvider.set(
      row.provider,
      (connCountByProvider.get(row.provider) ?? 0) + 1
    );
    const existing = connByProvider.get(row.provider);
    if (!existing || row.isPrimary) {
      connByProvider.set(row.provider, row);
    }
  }

  const catalog: CodePluginCatalogItem[] = PLUGIN_MANIFEST_LIST.map(
    (manifest) => {
      const installation = installById.get(manifest.id);
      const descriptor = getIntegrationByPluginId(manifest.id);
      const connection = descriptor
        ? connByProvider.get(descriptor.id)
        : undefined;

      return {
        author: manifest.author,
        category: manifest.category,
        categoryLabel: getCategoryLabel(manifest.category),
        description: manifest.description,
        enabled: installation?.isEnabled ?? false,
        id: manifest.id,
        installed: Boolean(installation),
        installedVersion: installation ? manifest.version : null,
        integration: descriptor
          ? {
              accountCount: connCountByProvider.get(descriptor.id) ?? 0,
              accountLabel:
                connection?.displayAlias ?? connection?.accountLabel ?? null,
              authMode: descriptor.authMode,
              connected: Boolean(connection),
              fields: descriptor.token.fields ?? [],
              helpUrl: descriptor.token.helpUrl,
              label: descriptor.label,
              modePermissions: {
                agent: "read_and_approved_write",
                chat: "read_only",
                may: "configured_categories",
                plan: "read_only",
              },
              needsReconnect: Boolean(connection?.needsReconnect),
              placeholder: descriptor.token.placeholder,
              providerId: descriptor.id,
              scopes: Array.isArray(connection?.scopes)
                ? connection.scopes.filter(
                    (s): s is string => typeof s === "string"
                  )
                : [],
              webOnlyAuth:
                descriptor.authMode === "oauth" ||
                descriptor.authMode === "github_app",
              webUrl: `/tools/plugins/${manifest.id}`,
            }
          : null,
        ...(manifest.minTier ? { minTier: manifest.minTier } : {}),
        name: manifest.name,
        permissions: manifest.permissions,
        tags: manifest.tags,
        tools: manifest.tools,
        version: manifest.version,
      };
    }
  );

  return {
    categories: PLUGIN_CATEGORIES.map((category) => ({
      ...category,
      name: category.label,
    })),
    catalog,
    personal: personal.map((item) => ({
      ...item,
      webOnlyAuth: item.kind === "oauth",
    })),
    vaultConfigured: isEncryptionConfigured(),
  };
}
