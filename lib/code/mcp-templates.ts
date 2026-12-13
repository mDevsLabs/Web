import "server-only";

import { tierMeetsMinimum } from "@/lib/auth/plan";
import { getMcpServersByUserId } from "@/lib/db/queries";
import { isEncryptionConfigured } from "@/lib/mcp/encryption";
import {
  isSecretConfigured,
  loadMcpSecretDescriptors,
} from "@/lib/mcp/secrets-config";
import {
  getMcpCategoryLabel,
  MCP_CATEGORIES,
  MCP_TEMPLATE_LIST,
} from "@/lib/mcp-templates/catalog";
import { isSupportedMcpOAuthTemplateId } from "@/lib/mcp-templates/oauth-allowlist";
import type {
  McpTemplateActivation,
  McpTemplateAuthType,
  McpTemplateCategory,
  McpTemplateCredential,
  McpTemplateTransport,
} from "@/lib/mcp-templates/types";

export type CodeMcpTemplateItem = {
  activation: McpTemplateActivation;
  author: string;
  authType: McpTemplateAuthType;
  category: string;
  categoryLabel: string;
  credentials: McpTemplateCredential[];
  description: string;
  docsUrl: string;
  enabled: boolean;
  id: string;
  installed: boolean;
  installedServerId: string | null;
  minTier: "free" | "plus" | "pro" | "max";
  missingRequiredCredentials: boolean;
  name: string;
  oauthSupported: boolean;
  readOnly: boolean;
  requireApproval: "always_allow" | "ask_permission" | "write_only";
  setupInstructions: string[];
  tags: string[];
  tierAllowed: boolean;
  transport: McpTemplateTransport;
  verifiedAt: string;
};

export type CodeMcpServerSummary = {
  authType: string;
  cachedToolCount: number;
  description: string | null;
  id: string;
  isEnabled: boolean;
  missingRequiredCredentials: boolean;
  name: string;
  templateId: string | null;
  transport: string;
  uptimeStatus: string | null;
};

export type CodeMcpTemplatesSnapshot = {
  categories: McpTemplateCategory[];
  servers: CodeMcpServerSummary[];
  templates: CodeMcpTemplateItem[];
  vaultConfigured: boolean;
};

/**
 * Construit le catalogue complet `lib/mcp-templates` fusionné avec les serveurs
 * MCP du compte utilisateur, sans jamais exposer aucun secret ou jeton.
 */
export async function buildCodeMcpTemplatesSnapshot(params: {
  tier: string | null | undefined;
  userId: string;
}): Promise<CodeMcpTemplatesSnapshot> {
  const { tier, userId } = params;
  const rawServers = await getMcpServersByUserId({ userId });

  const serverSecretsById = new Map(
    await Promise.all(
      rawServers.map(async (server) => {
        const descriptors = await loadMcpSecretDescriptors({
          serverId: server.id,
          userId,
        }).catch(() => []);
        return [server.id, descriptors] as const;
      })
    )
  );

  const serverByTemplateId = new Map<string, (typeof rawServers)[number]>();
  for (const server of rawServers) {
    if (server.templateId && !serverByTemplateId.has(server.templateId)) {
      serverByTemplateId.set(server.templateId, server);
    }
  }

  const templateById = new Map(MCP_TEMPLATE_LIST.map((t) => [t.id, t]));

  const hasMissingCredentials = (
    serverId: string | null,
    templateId: string | null | undefined
  ) => {
    if (!templateId) {
      return false;
    }
    const tpl = templateById.get(templateId);
    if (!tpl) {
      return false;
    }
    const descriptors = serverId ? (serverSecretsById.get(serverId) ?? []) : [];
    if (tpl.authType === "oauth2") {
      return !isSecretConfigured(descriptors, "token");
    }
    return tpl.credentials
      .filter((cred) => cred.required)
      .some((cred) => !isSecretConfigured(descriptors, cred.key));
  };

  const templates: CodeMcpTemplateItem[] = MCP_TEMPLATE_LIST.map((tpl) => {
    const installedServer = serverByTemplateId.get(tpl.id);
    const installedServerId = installedServer?.id ?? null;
    return {
      activation: tpl.activation,
      author: tpl.author,
      authType: tpl.authType,
      category: tpl.category,
      categoryLabel: getMcpCategoryLabel(tpl.category),
      credentials: tpl.credentials,
      description: tpl.description,
      docsUrl: tpl.docsUrl,
      enabled: installedServer?.isEnabled ?? false,
      id: tpl.id,
      installed: Boolean(installedServer),
      installedServerId,
      minTier: tpl.minTier,
      missingRequiredCredentials: installedServer
        ? hasMissingCredentials(installedServer.id, tpl.id)
        : tpl.credentials.some((c) => c.required) || tpl.authType === "oauth2",
      name: tpl.name,
      oauthSupported: isSupportedMcpOAuthTemplateId(tpl.id),
      readOnly: tpl.readOnly,
      requireApproval: tpl.requireApproval,
      setupInstructions: tpl.setupInstructions,
      tags: tpl.tags,
      tierAllowed: tierMeetsMinimum(tier, tpl.minTier),
      transport: tpl.transport,
      verifiedAt: tpl.verifiedAt,
    };
  });

  const servers: CodeMcpServerSummary[] = rawServers.map((server) => ({
    authType: server.authType,
    cachedToolCount: Array.isArray(server.toolsCache)
      ? server.toolsCache.length
      : 0,
    description: server.description ?? null,
    id: server.id,
    isEnabled: server.isEnabled,
    missingRequiredCredentials: hasMissingCredentials(
      server.id,
      server.templateId
    ),
    name: server.name,
    templateId: server.templateId ?? null,
    transport: server.transport,
    uptimeStatus: server.uptimeStatus ?? null,
  }));

  return {
    categories: MCP_CATEGORIES,
    servers,
    templates,
    vaultConfigured: isEncryptionConfigured(),
  };
}
