import "server-only";

import type { Tool } from "ai";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  getMcpServerById,
  getUserMcpPrefs,
  logMcpExecution,
  updateMcpServerStats,
} from "@/lib/db/queries/mcp";
import { getPluginInstallationsByUserId } from "@/lib/db/queries/planning";
import { createIntegrationSecretResolver } from "@/lib/integrations/tokens";
import { mcpServerToConfig } from "@/lib/mcp/chat-tools";
import { isTrustedMcpServer } from "@/lib/mcp/classifier";
import {
  callMcpTool,
  fetchMcpTools,
  isToolEnabled,
  validateMcpConfig,
} from "@/lib/mcp/client";
import { ensureFreshMcpOAuthAccessToken } from "@/lib/mcp/oauth";
import {
  assertMcpRuntimeEnabled,
  toMcpRuntimePreferences,
} from "@/lib/mcp/policy";
import { redactMcpError, redactMcpText } from "@/lib/mcp/redaction";
import {
  loadMcpSecretDescriptors,
  mergeMcpSecrets,
} from "@/lib/mcp/secrets-config";
import type { McpServerConfig, McpToolDefinition } from "@/lib/mcp/types";
import { resolvePluginId } from "@/lib/plugins/core/catalog";
import { createPluginTools } from "@/lib/plugins/core/server";
import { customPluginChatTools } from "@/lib/plugins/core/user-plugin-tools";

const PLUGIN_TARGET_PREFIX = "plugin-";
const SERVER_TARGET_PREFIX = "server-";
export type CodeGatewayMode = "agent" | "plan";

export function parseCodeGatewayMode(
  raw: string | null | undefined
): CodeGatewayMode {
  return raw?.trim().toLowerCase() === "plan" ? "plan" : "agent";
}

function isMcpToolAllowedInPlan(
  tool: McpToolDefinition,
  config: McpServerConfig
): boolean {
  return (
    isTrustedMcpServer({
      id: config.id,
      transport: config.transport,
      url: config.url,
    }) &&
    tool.annotations?.readOnlyHint === true &&
    tool.annotations?.destructiveHint !== true
  );
}
const EMPTY_OBJECT_SCHEMA = {
  additionalProperties: true,
  properties: {},
  type: "object",
} as const;

type JsonRpcId = string | number | null;

type JsonRpcRequest = {
  id?: JsonRpcId;
  jsonrpc?: string;
  method?: string;
  params?: Record<string, unknown>;
};

type McpListedTool = {
  description?: string;
  inputSchema: Record<string, unknown>;
  name: string;
};

type McpContentPart =
  | { text: string; type: "text" }
  | { data: string; mimeType: string; type: "image" }
  | { resource: { text?: string; uri: string }; type: "resource" };

function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  status = 200
): Response {
  return Response.json(
    {
      error: { code, message: redactMcpText(message) },
      id,
      jsonrpc: "2.0",
    },
    { status }
  );
}

function jsonRpcResult(
  id: JsonRpcId,
  result: unknown,
  headers?: HeadersInit
): Response {
  return Response.json(
    {
      id,
      jsonrpc: "2.0",
      result,
    },
    { headers, status: 200 }
  );
}

function toJsonSchema(rawSchema: unknown): Record<string, unknown> {
  if (!rawSchema) {
    return { ...EMPTY_OBJECT_SCHEMA };
  }
  if (
    typeof rawSchema === "object" &&
    "jsonSchema" in rawSchema &&
    (rawSchema as { jsonSchema?: unknown }).jsonSchema &&
    typeof (rawSchema as { jsonSchema?: unknown }).jsonSchema === "object"
  ) {
    return (rawSchema as { jsonSchema: Record<string, unknown> }).jsonSchema;
  }
  if (typeof rawSchema === "object" && "_zod" in rawSchema) {
    try {
      const converted = z.toJSONSchema(rawSchema as z.ZodTypeAny, {
        unrepresentable: "any",
      }) as Record<string, unknown>;
      if (converted && typeof converted === "object") {
        return converted;
      }
    } catch {
      return { ...EMPTY_OBJECT_SCHEMA };
    }
  }
  if (typeof rawSchema === "object" && "type" in rawSchema) {
    return rawSchema as Record<string, unknown>;
  }
  return { ...EMPTY_OBJECT_SCHEMA };
}

function formatToolCallResult(raw: unknown): {
  content: Array<{ text: string; type: "text" }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
} {
  const isError =
    Boolean(raw) &&
    typeof raw === "object" &&
    ("error" in (raw as Record<string, unknown>) ||
      (raw as { ok?: unknown }).ok === false);

  const text =
    typeof raw === "string" ? raw : JSON.stringify(raw ?? null, null, 2);
  const base: {
    content: Array<{ text: string; type: "text" }>;
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
  } = {
    content: [{ text: redactMcpText(text), type: "text" }],
  };

  if (isError) {
    base.isError = true;
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    base.structuredContent = raw as Record<string, unknown>;
  }
  return base;
}

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

async function resolvePluginToolsForUser(
  userId: string,
  pluginId?: string,
  mode: CodeGatewayMode = "agent"
): Promise<Record<string, Tool>> {
  const targetCanonicalId = pluginId ? resolvePluginId(pluginId) : undefined;
  const installations = await getPluginInstallationsByUserId({ userId });
  const enabledPluginIds = [
    ...new Set(
      installations
        .filter(
          (row) =>
            row.isEnabled &&
            (!targetCanonicalId ||
              resolvePluginId(row.pluginId) === targetCanonicalId)
        )
        .map((row) => resolvePluginId(row.pluginId))
    ),
  ];

  const secretResolver = createIntegrationSecretResolver({ userId });
  const builtinTools =
    enabledPluginIds.length > 0
      ? createPluginTools(
          {
            // En mode Plan, le canal `chat` impose la lecture seule sur tous
            // les plugins natifs (aucun outil `effect: "write"` instancié).
            channel: mode === "plan" ? "chat" : "agent",
            secretResolver,
            userId,
          },
          enabledPluginIds
        )
      : {};

  // Si on cible un plugin précis déjà trouvé côté catalogue natif ou si un plugin OAuth
  // personnalisé correspond à pluginId, on isole ses outils au lieu de tout mélanger.
  const customTools = await customPluginChatTools(userId);
  if (pluginId) {
    if (Object.keys(builtinTools).length > 0) {
      return builtinTools;
    }
    const customList = await import(
      "@/lib/plugins/core/user-plugin-store"
    ).then((mod) => mod.listUserPlugins(userId));
    const matchingCustom = customList.some(
      (item) => item.id === pluginId && item.isEnabled && item.kind === "oauth"
    );
    return matchingCustom ? (customTools.tools as Record<string, Tool>) : {};
  }

  return {
    ...builtinTools,
    ...(customTools.tools as Record<string, Tool>),
  };
}

async function listPluginMcpTools(
  userId: string,
  pluginId?: string,
  mode: CodeGatewayMode = "agent"
): Promise<McpListedTool[]> {
  const tools = await resolvePluginToolsForUser(userId, pluginId, mode);
  return Object.entries(tools)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, item]) => ({
      description:
        typeof item.description === "string"
          ? item.description
          : `Outil plugin mAI : ${name}`,
      inputSchema: toJsonSchema(item.inputSchema),
      name,
    }));
}

async function callPluginMcpTool(params: {
  args: Record<string, unknown>;
  mode?: CodeGatewayMode;
  name: string;
  pluginId?: string;
  signal?: AbortSignal;
  userId: string;
}) {
  const tools = await resolvePluginToolsForUser(
    params.userId,
    params.pluginId,
    params.mode ?? "agent"
  );
  const selected = tools[params.name];
  if (!selected || typeof selected.execute !== "function") {
    throw new Error(
      params.mode === "plan"
        ? `Outil refusé en mode Plan (lecture seule) : ${params.name}`
        : `Outil plugin introuvable ou non activé : ${params.name}`
    );
  }
  const output = await selected.execute(params.args as never, {
    abortSignal: params.signal ?? new AbortController().signal,
    context: {},
    messages: [],
    toolCallId: `mai-code-plugin-${Date.now()}`,
  });
  return formatToolCallResult(output);
}

async function resolveUserMcpServerRuntime(params: {
  serverId: string;
  userId: string;
}): Promise<McpServerConfig> {
  const [server, rawPrefs] = await Promise.all([
    getMcpServerById({ id: params.serverId, userId: params.userId }),
    getUserMcpPrefs(params.userId),
  ]);
  if (!server || server.isEnabled === false) {
    throw new Error("Serveur MCP introuvable ou désactivé.");
  }

  const runtimePrefs = toMcpRuntimePreferences(rawPrefs);
  const baseConfig = mcpServerToConfig(server);
  assertMcpRuntimeEnabled(baseConfig, runtimePrefs);

  const descriptors = await loadMcpSecretDescriptors({
    serverId: server.id,
    userId: params.userId,
  });
  const secrets = mergeMcpSecrets({
    args: server.args,
    authConfig: server.authConfig,
    authType: server.authType,
    env: server.env,
    headers: server.headers,
    secrets: descriptors,
  });

  const config: McpServerConfig = {
    args: (secrets.args ?? server.args) as string[] | undefined,
    authConfig: secrets.authConfig as McpServerConfig["authConfig"],
    authType: (server.authType ?? "none") as McpServerConfig["authType"],
    command: server.command,
    env: secrets.env,
    headers: secrets.headers,
    id: server.id,
    name: server.name,
    rateLimitPerMin: server.rateLimitPerMin ?? undefined,
    requireApproval: (server.requireApproval ??
      undefined) as McpServerConfig["requireApproval"],
    timeoutMs: server.timeoutMs ?? undefined,
    toolOverrides:
      server.toolOverrides && typeof server.toolOverrides === "object"
        ? (server.toolOverrides as McpServerConfig["toolOverrides"])
        : undefined,
    toolsCache: Array.isArray(server.toolsCache)
      ? (server.toolsCache as McpToolDefinition[])
      : undefined,
    transport: server.transport as McpServerConfig["transport"],
    url: server.url,
  };

  if (config.authType === "oauth2") {
    const token = await ensureFreshMcpOAuthAccessToken({
      serverId: server.id,
      userId: params.userId,
    });
    if (!token.ok) {
      throw new Error(token.error);
    }
    config.authConfig = {
      ...(config.authConfig ?? {}),
      token: token.accessToken,
    };
  }

  validateMcpConfig(config);
  return config;
}

function toListedMcpTools(
  rawTools: McpToolDefinition[],
  config: McpServerConfig,
  mode: CodeGatewayMode = "agent"
): McpListedTool[] {
  return rawTools
    .filter(
      (tool) =>
        isToolEnabled(config, tool.name) &&
        (mode !== "plan" || isMcpToolAllowedInPlan(tool, config))
    )
    .map((tool) => ({
      description: tool.description,
      inputSchema: toJsonSchema(tool.inputSchema),
      name: tool.name,
    }));
}

async function listUserMcpTools(params: {
  mode?: CodeGatewayMode;
  serverId: string;
  userId: string;
}): Promise<McpListedTool[]> {
  const config = await resolveUserMcpServerRuntime(params);
  try {
    const tools = await fetchMcpTools(config);
    return toListedMcpTools(tools, config, params.mode ?? "agent");
  } catch (error) {
    // Repli sur le cache DB uniquement si le serveur vient de tomber passagèrement
    // et possède un instantané d'outils exploitable.
    const cached = Array.isArray(config.toolsCache) ? config.toolsCache : [];
    if (cached.length > 0) {
      return toListedMcpTools(cached, config);
    }
    throw error;
  }
}

function summarizeMcpContent(parts: readonly McpContentPart[]): string {
  return parts
    .map((part) => {
      if (part.type === "text") {
        return part.text;
      }
      if (part.type === "resource") {
        return part.resource.text ?? part.resource.uri;
      }
      return `[image ${part.mimeType}]`;
    })
    .filter(Boolean)
    .join("\n");
}

function sanitizeMcpContent(
  parts: readonly McpContentPart[]
): McpContentPart[] {
  return parts.map((part) => {
    if (part.type === "text") {
      return { text: redactMcpText(part.text), type: "text" as const };
    }
    if (part.type === "resource") {
      return {
        resource: {
          ...(part.resource.text === undefined
            ? {}
            : { text: redactMcpText(part.resource.text) }),
          uri: part.resource.uri,
        },
        type: "resource" as const,
      };
    }
    return part;
  });
}

async function executeUserMcpTool(params: {
  args: Record<string, unknown>;
  name: string;
  serverId: string;
  userId: string;
}) {
  const config = await resolveUserMcpServerRuntime({
    serverId: params.serverId,
    userId: params.userId,
  });
  if (!isToolEnabled(config, params.name)) {
    throw new Error(`Outil MCP désactivé : ${params.name}`);
  }

  const startedAt = Date.now();
  const result = await callMcpTool(config, params.name, params.args);
  const durationMs = Date.now() - startedAt;
  const parts = Array.isArray(result.content)
    ? (result.content as McpContentPart[])
    : [];
  const summary = summarizeMcpContent(parts);

  // Journalisation best-effort pour garder l'audit mAI Web à jour.
  await Promise.allSettled([
    logMcpExecution({
      approvalStatus: "auto_approved",
      durationMs,
      error: result.isError ? summary : undefined,
      inputPayload: params.args,
      outputPayload: result.isError
        ? undefined
        : { text: summary.slice(0, 500) },
      serverId: params.serverId,
      serverName: config.name,
      toolName: params.name,
      userId: params.userId,
    }),
    updateMcpServerStats({
      durationMs,
      id: params.serverId,
      success: !result.isError,
      userId: params.userId,
    }),
  ]);

  return {
    content: sanitizeMcpContent(parts),
    ...(result.isError ? { isError: true } : {}),
  };
}

type ParsedGatewayTarget =
  | { kind: "plugins" }
  | { kind: "plugin"; pluginId: string }
  | { kind: "server"; serverId: string };

function parseSingleTarget(target: string): ParsedGatewayTarget | null {
  const normalized = target.trim();
  if (normalized === "plugins") {
    return { kind: "plugins" };
  }
  if (normalized.startsWith(PLUGIN_TARGET_PREFIX)) {
    const pluginId = normalized.slice(PLUGIN_TARGET_PREFIX.length).trim();
    if (/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(pluginId)) {
      return { kind: "plugin", pluginId };
    }
  }
  if (normalized.startsWith(SERVER_TARGET_PREFIX)) {
    const serverId = normalized.slice(SERVER_TARGET_PREFIX.length).trim();
    if (/^[0-9a-f-]{8,64}$/i.test(serverId)) {
      return { kind: "server", serverId };
    }
  }
  return null;
}

async function handleJsonRpcMessage(params: {
  message: JsonRpcRequest;
  mode: CodeGatewayMode;
  signal?: AbortSignal;
  target: ParsedGatewayTarget;
  userId: string;
}): Promise<Response> {
  const { message, mode, target, userId } = params;
  const id: JsonRpcId =
    typeof message.id === "string" || typeof message.id === "number"
      ? message.id
      : null;
  const isNotification =
    message.id === undefined &&
    typeof message.method === "string" &&
    message.method.startsWith("notifications/");

  if (isNotification || message.method === "notifications/initialized") {
    return new Response(null, { status: 202 });
  }

  if (typeof message.method !== "string") {
    return jsonRpcError(id, -32_600, "Requête JSON-RPC invalide.", 400);
  }

  if (message.method === "initialize") {
    const requestedVersion =
      typeof message.params?.protocolVersion === "string"
        ? message.params.protocolVersion
        : DEFAULT_PROTOCOL_VERSION;
    const serverName =
      target.kind === "plugins"
        ? "mai-plugins"
        : target.kind === "plugin"
          ? `mai-plugin-${target.pluginId}`
          : `mai-mcp-${target.serverId.slice(0, 8)}`;

    return jsonRpcResult(
      id,
      {
        capabilities: {
          tools: { listChanged: false },
        },
        protocolVersion: requestedVersion,
        serverInfo: {
          name: serverName,
          version: "1.0.0",
        },
      },
      {
        "mcp-session-id":
          target.kind === "plugin"
            ? `stateless-plugin-${target.pluginId}`
            : `stateless-${target.kind}`,
      }
    );
  }

  if (message.method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (message.method === "tools/list") {
    try {
      const tools =
        target.kind === "plugins"
          ? await listPluginMcpTools(userId, undefined, mode)
          : target.kind === "plugin"
            ? await listPluginMcpTools(userId, target.pluginId, mode)
            : await listUserMcpTools({
                mode,
                serverId: target.serverId,
                userId,
              });
      return jsonRpcResult(id, { tools });
    } catch (error) {
      return jsonRpcError(
        id,
        -32_603,
        `Impossible de lister les outils MCP : ${redactMcpError(error)}`
      );
    }
  }

  if (message.method === "tools/call") {
    const toolName =
      typeof message.params?.name === "string" ? message.params.name : "";
    const args =
      message.params?.arguments &&
      typeof message.params.arguments === "object" &&
      !Array.isArray(message.params.arguments)
        ? (message.params.arguments as Record<string, unknown>)
        : {};

    if (!toolName) {
      return jsonRpcError(id, -32_602, "Nom d'outil MCP manquant.");
    }

    try {
      if (mode === "plan" && target.kind === "server") {
        const allowedTools = await listUserMcpTools({
          mode: "plan",
          serverId: target.serverId,
          userId,
        });
        if (!allowedTools.some((t) => t.name === toolName)) {
          return jsonRpcResult(id, {
            content: [
              {
                text: `Outil MCP "${toolName}" refusé en mode Plan (lecture seule stricte).`,
                type: "text",
              },
            ],
            isError: true,
          });
        }
      }

      const result =
        target.kind === "plugins"
          ? await callPluginMcpTool({
              args,
              mode,
              name: toolName,
              signal: params.signal,
              userId,
            })
          : target.kind === "plugin"
            ? await callPluginMcpTool({
                args,
                mode,
                name: toolName,
                pluginId: target.pluginId,
                signal: params.signal,
                userId,
              })
            : await executeUserMcpTool({
                args,
                name: toolName,
                serverId: target.serverId,
                userId,
              });
      return jsonRpcResult(id, result);
    } catch (error) {
      return jsonRpcResult(id, {
        content: [{ text: redactMcpError(error), type: "text" }],
        isError: true,
      });
    }
  }

  return jsonRpcError(
    id,
    -32_601,
    `Méthode MCP non prise en charge : ${message.method}`
  );
}

/**
 * Traite une requête MCP Streamable HTTP sans état (`POST`) pour :
 * - `target === "plugins"` (plugins natifs activés + plugins OAuth utilisateur) ;
 * - `target === "server-<id>"` (serveur MCP personnel dont les secrets restent sur le serveur Next).
 */
export async function handleCodeMcpGatewayPost(params: {
  request: Request;
  target: string;
  userId: string;
}): Promise<Response> {
  const parsedTarget = parseSingleTarget(params.target);
  if (!parsedTarget) {
    return Response.json({ error: "Cible MCP inconnue." }, { status: 404 });
  }

  // SEC-35 : lecture JSON bornée avant matérialisation (anti-DoS).
  const bodyResult = await readBoundedJsonBody(
    params.request,
    BODY_LIMITS.IMPORT_OR_WEBHOOK
  );
  if (!bodyResult.ok) {
    return jsonRpcError(
      null,
      -32_700,
      "Corps JSON invalide ou trop volumineux.",
      bodyResult.response.status
    );
  }
  const body: unknown = bodyResult.data;

  const mode = parseCodeGatewayMode(
    new URL(params.request.url).searchParams.get("mode")
  );

  if (Array.isArray(body)) {
    const responses = await Promise.all(
      body.map(async (item) => {
        if (!item || typeof item !== "object") {
          return {
            error: { code: -32_600, message: "Élément batch invalide." },
            id: null,
            jsonrpc: "2.0",
          };
        }
        const res = await handleJsonRpcMessage({
          message: item as JsonRpcRequest,
          mode,
          signal: params.request.signal,
          target: parsedTarget,
          userId: params.userId,
        });
        if (res.status === 202) {
          return null;
        }
        return (await res.json()) as unknown;
      })
    );
    const filtered = responses.filter((item) => item !== null);
    if (filtered.length === 0) {
      return new Response(null, { status: 202 });
    }
    return Response.json(filtered, { status: 200 });
  }

  if (!body || typeof body !== "object") {
    return jsonRpcError(null, -32_600, "Requête JSON-RPC invalide.", 400);
  }

  return handleJsonRpcMessage({
    message: body as JsonRpcRequest,
    mode,
    signal: params.request.signal,
    target: parsedTarget,
    userId: params.userId,
  });
}
