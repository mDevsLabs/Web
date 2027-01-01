import "server-only";

import type { z } from "zod";
import { defineTool } from "@/lib/agent/tools/define-tool";
import type { AgentTool, RegisteredAgentTool } from "@/lib/agent/types";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import { getUserMcpPrefs } from "@/lib/db/queries";
import type { McpServer } from "@/lib/db/schema";
import { inputSchemaFor, mcpServerToConfig } from "@/lib/mcp/chat-tools";
import {
  classifyToolAction,
  isTrustedMcpServer,
  logMcpExecutionDecision,
  needsApproval,
} from "@/lib/mcp/classifier";
import {
  callMcpTool,
  getFilteredTools,
  type McpRuntimePrefs,
  resolveRequireApproval,
  validateMcpConfig,
} from "@/lib/mcp/client";
import { assertMcpRuntimeEnabled } from "@/lib/mcp/policy";
import {
  allocateMcpProviderToolIds,
  mcpModelDescription,
  mcpProviderToolId,
  mcpToolBindingKey,
} from "@/lib/mcp/provider-tool-id";
import { redactMcpText } from "@/lib/mcp/redaction";
import {
  loadMcpSecretDescriptors,
  mergeMcpSecrets,
} from "@/lib/mcp/secrets-config";
import type {
  McpApprovalPolicy,
  McpServerConfig,
  McpToolCallResult,
} from "@/lib/mcp/types";

// Adaptateur MCP → AgentTool : les serveurs MCP installés et activés par
// l'utilisateur deviennent des outils Agent réellement exécutables. Chaque
// outil porte source "mcp" et catégorie "mcp" (le sélecteur et la timeline
// l'affichent comme tel). Les secrets chiffrés sont déchiffrés ici, côté
// serveur, au moment de la définition — jamais envoyés au modèle, jamais
// journalisés, jamais présents dans une URL ou le résultat d'exécution.
//
// La sélection d'outils par étape reste celle du runtime : ces outils sont
// simplement ajoutés au pool d'outils du run. Une réorientation peut les
// retirer au prochain point sûr (signature de sélection).

export function mcpAgentToolId(params: {
  serverId: string;
  toolName: string;
}): string {
  return mcpProviderToolId(params);
}

function boundedMcpResult(result: McpToolCallResult): unknown {
  try {
    const serialized = JSON.stringify(result);
    if (serialized.length <= 50_000) return result;
  } catch {}
  return {
    content: Array.isArray(result.content)
      ? result.content.slice(0, 10)
      : undefined,
    truncated: true,
  };
}

export async function buildMcpAgentTools(params: {
  allowedToolNames?: string[] | null;
  providerToolIds?: ReadonlyMap<string, string>;
  server: McpServer;
  userId: string;
}): Promise<RegisteredAgentTool[]> {
  if (!params.server.isEnabled) {
    return [];
  }

  // Une erreur de lecture des préférences doit supprimer le pool MCP, jamais
  // le laisser ouvert par défaut.
  const storedPrefs = await getUserMcpPrefs(params.userId).catch(() => null);
  if (!storedPrefs) {
    return [];
  }
  const prefs: McpRuntimePrefs = {
    allowStdio: storedPrefs.allowStdio,
    globalKillSwitch: storedPrefs.globalKillSwitch,
  };
  if (prefs.globalKillSwitch) {
    return [];
  }

  const serverConfig: McpServerConfig = {
    ...mcpServerToConfig(params.server),
    isEnabled: params.server.isEnabled,
    rateLimitPerMin:
      params.server.rateLimitPerMin ?? storedPrefs.defaultRateLimitPerMin,
    requireApproval: params.server.requireApproval as McpApprovalPolicy,
    timeoutMs:
      params.server.timeoutMs ?? storedPrefs.defaultTimeoutMs ?? 15_000,
  };
  try {
    assertMcpRuntimeEnabled(serverConfig, prefs);
  } catch {
    return [];
  }
  const cachedTools = getFilteredTools(serverConfig);
  if (cachedTools.length === 0) {
    return [];
  }

  // Secrets : déchiffrés une fois par run, fusionnés dans la configuration
  // d'appel. En cas d'échec de déchiffrement, la valeur est ignorée (jamais
  // de secret vide envoyé).
  let secrets: Awaited<ReturnType<typeof loadMcpSecretDescriptors>>;
  try {
    secrets = await loadMcpSecretDescriptors({
      serverId: params.server.id,
      userId: params.userId,
    });
  } catch {
    return [];
  }
  const merged = mergeMcpSecrets({
    args: params.server.args,
    authConfig: params.server.authConfig,
    authType: params.server.authType,
    env: params.server.env,
    headers: params.server.headers,
    secrets,
  });
  if (merged.args) {
    serverConfig.args = merged.args;
  }
  serverConfig.authConfig = merged.authConfig;
  serverConfig.env = merged.env;
  serverConfig.headers = merged.headers;
  if (params.server.authType === "oauth2") {
    try {
      const { ensureFreshMcpOAuthAccessToken } = await import(
        "@/lib/mcp/oauth"
      );
      const refreshed = await ensureFreshMcpOAuthAccessToken({
        serverId: params.server.id,
        userId: params.userId,
      });
      if (!refreshed.ok) {
        return [];
      }
      serverConfig.authConfig = {
        ...(serverConfig.authConfig ?? {}),
        token: refreshed.accessToken,
      };
    } catch {
      return [];
    }
  }
  try {
    validateMcpConfig(serverConfig);
  } catch {
    return [];
  }

  // Filtre d'outils MCP issu des Skills (C-14, fail-closed) : `null` refuse
  // tout outil de ce serveur ; un tableau impose une liste blanche stricte.
  if (params.allowedToolNames === null) {
    return [];
  }
  const allowedSet = Array.isArray(params.allowedToolNames)
    ? new Set(
        params.allowedToolNames.filter((name) => typeof name === "string")
      )
    : null;

  const tools: RegisteredAgentTool[] = [];
  for (const cached of cachedTools) {
    if (allowedSet !== null && !allowedSet.has(cached.name)) {
      continue;
    }
    const toolId =
      params.providerToolIds?.get(
        mcpToolBindingKey(params.server.id, cached.name)
      ) ??
      mcpAgentToolId({
        serverId: params.server.id,
        toolName: cached.name,
      });
    const summary = `[MCP · ${redactMcpText(params.server.name, 120)}] ${redactMcpText(cached.name, 160)}`;
    const trustedServer = isTrustedMcpServer({
      id: params.server.id,
      templateId: params.server.templateId,
      transport: params.server.transport,
      url: params.server.url,
    });
    const actionType = classifyToolAction(
      cached.name,
      cached.description,
      cached.annotations,
      { trustedServer }
    );
    const policy = resolveRequireApproval(serverConfig, cached.name);
    const requiresApproval = needsApproval(
      policy,
      actionType,
      cached.annotations,
      { trustedServer }
    );
    // Seule une source allowlistée + annotation readOnlyHint prouve la lecture seule.
    const readOnly =
      trustedServer &&
      actionType === "read" &&
      cached.annotations?.readOnlyHint === true;
    logMcpExecutionDecision({
      actionType,
      decision: requiresApproval ? "ask" : "allow",
      policy,
      readOnlyHint: cached.annotations?.readOnlyHint === true,
      serverId: params.server.id,
      serverName: params.server.name,
      stage: "prepare",
      toolName: cached.name,
      trustedServer,
    });
    const idempotencyKey =
      cached.annotations?.idempotentHint === true
        ? `${params.server.id}:${cached.name}`
        : undefined;

    const agentTool: AgentTool<Record<string, unknown>> = defineTool<
      Record<string, unknown>
    >({
      availability: {
        categories: ["mcp"],
        requires: { tools: true },
        tiers: "all",
      },
      category: "mcp",
      description: mcpModelDescription({
        description: cached.description,
        serverName: params.server.name,
        toolName: cached.name,
      }),
      execute: async (input, context) => {
        logMcpExecutionDecision({
          actionType,
          decision: requiresApproval ? "ask" : "allow",
          policy,
          readOnlyHint: cached.annotations?.readOnlyHint === true,
          serverId: params.server.id,
          serverName: params.server.name,
          stage: "execute",
          toolName: cached.name,
          trustedServer,
        });
        try {
          const result = await callMcpTool(
            serverConfig,
            cached.name,
            input,
            prefs,
            context.signal
          );
          if (result?.isError) {
            return toolFailure(
              "tool_failed",
              `Le serveur MCP « ${redactMcpText(params.server.name, 120)} » a signalé une erreur pour ${redactMcpText(cached.name, 160)}.`,
              // Erreur applicative du serveur : l'action a pu être appliquée.
              { category: "permanent", retryable: false }
            );
          }
          return toolSuccess(boundedMcpResult(result), [
            {
              id: `${params.server.id}:${cached.name}`,
              kind: "mcp",
              metadata: {
                serverId: params.server.id,
                toolName: cached.name,
              },
              title: `${params.server.name} · ${cached.name}`,
            },
          ]);
        } catch {
          return toolFailure(
            "tool_failed",
            `L'appel MCP « ${redactMcpText(cached.name, 160)} » sur ${redactMcpText(params.server.name, 120)} a échoué (serveur injoignable ou erreur d'authentification).`,
            // Un échec réseau sur une mutation externe ne doit PAS être
            // rejoué : le serveur a pu appliquer l'action avant la coupure.
            {
              category: readOnly ? "transient" : "permanent",
              retryable: readOnly,
            }
          );
        }
      },
      id: toolId,
      name: `${params.server.name} · ${cached.name}`,
      permissions: {
        default: requiresApproval ? "ask" : "auto",
        destructive: actionType === "delete",
        idempotencyKey,
        impact: readOnly
          ? "read"
          : actionType === "delete"
            ? "deletion"
            : "external_mutation",
        readOnly,
      },
      schema: inputSchemaFor(cached) as z.ZodType<Record<string, unknown>>,
      source: "mcp",
      summarize: () => summary,
    });
    tools.push(agentTool as RegisteredAgentTool);
  }
  return tools;
}

function indexMcpProviderToolIds(
  servers: readonly McpServer[]
): Map<string, string> {
  const entries = servers.flatMap((server) => {
    if (!server.isEnabled) {
      return [];
    }
    return getFilteredTools(mcpServerToConfig(server)).map((cached) => ({
      serverId: server.id,
      serverName: server.name,
      toolName: cached.name,
    }));
  });
  return new Map(
    allocateMcpProviderToolIds(entries).map((binding) => [
      mcpToolBindingKey(binding.serverId, binding.toolName),
      binding.providerToolId,
    ])
  );
}

// Outils MCP d'un utilisateur : serveurs activés, outils en cache découverts.
// Une erreur de lecture ne bloque jamais le run : le pool reste utilisable.
export async function listMcpAgentTools(params: {
  mcpToolFilter?: Record<string, string[] | null> | null;
  servers: McpServer[];
  serverIds?: readonly string[] | null;
  userId: string;
}): Promise<RegisteredAgentTool[]> {
  // `undefined` = appel interne historique (pool global). Un tableau, même
  // vide, est une whitelist stricte : un Agent sans serveur sélectionné n'a
  // donc aucun MCP disponible.
  const requestedServerIds = params.serverIds;
  const selectedIds =
    requestedServerIds === null || requestedServerIds === undefined
      ? null
      : new Set(requestedServerIds.filter((id) => typeof id === "string"));
  const servers =
    selectedIds === null
      ? params.servers
      : params.servers.filter((server) => selectedIds.has(server.id));
  if (servers.length === 0) {
    return [];
  }

  const toolFilterMap =
    params.mcpToolFilter && typeof params.mcpToolFilter === "object"
      ? params.mcpToolFilter
      : null;

  const providerToolIds = indexMcpProviderToolIds(servers);
  const results = await Promise.all(
    servers.map((server) => {
      // Fail-closed : si le serveur apparaît dans le filtre avec `null` ou une
      // valeur non-tableau, aucun outil de ce serveur n'est chargé.
      let allowedToolNames: string[] | null | undefined;
      if (toolFilterMap && Object.hasOwn(toolFilterMap, server.id)) {
        const entry = toolFilterMap[server.id];
        allowedToolNames = Array.isArray(entry) ? entry : null;
      }
      return buildMcpAgentTools({
        allowedToolNames,
        providerToolIds,
        server,
        userId: params.userId,
      }).catch(() => []);
    })
  );
  return results.flat();
}
