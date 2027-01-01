import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { checkKeyedRateLimit } from "@/lib/ratelimit";
import { isCloudflareRuntime } from "@/lib/runtime/platform";
import { safeFetchText } from "@/lib/web/safe-fetch";
import {
  callBuiltinBridgeTool,
  listBuiltinBridgeTools,
  resolveBuiltinHttpBridge,
} from "./builtin-http-bridge";
import {
  assertMcpRuntimeEnabled,
  checkAllowStdio,
  isForbiddenStdioEnvKey,
  isGenericInterpreter,
  type McpRuntimePolicyInput,
  type McpRuntimePreferences,
} from "./policy";
import {
  isMcpSecretKey,
  looksLikeMcpSecret,
  redactMcpError,
  redactMcpText,
  redactMcpValue,
} from "./redaction";

export { checkAllowStdio, checkGlobalKillSwitch } from "./policy";

import type {
  McpApprovalPolicy,
  McpJsonRpcNotification,
  McpJsonRpcRequest,
  McpJsonRpcResponse,
  McpServerConfig,
  McpToolCallResult,
  McpToolDefinition,
  McpToolOverride,
} from "./types";

export const MCP_DEFAULT_TIMEOUT_MS = 15_000;
export const MCP_MIN_TIMEOUT_MS = 1000;
export const MCP_MAX_TIMEOUT_MS = 120_000;
export const MCP_MAX_TOOL_PAGES = 20;
const MCP_PROTOCOL_VERSION = "2024-11-05";
const MCP_CLIENT_INFO = { name: "mAI-Web", version: "1.0.0" };

export type McpRuntimePrefs = McpRuntimePolicyInput &
  Partial<McpRuntimePreferences>;

const APPROVAL_POLICIES = new Set<McpApprovalPolicy>([
  "always_allow",
  "ask_permission",
  "write_only",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (!isRecord(value)) return false;
  return Object.values(value).every((item) => typeof item === "string");
}

// ── Helpers contrôle fin per-tool ──────────────────────────────────────────
export function isToolEnabled(
  config: McpServerConfig,
  toolName: string
): boolean {
  if (typeof toolName !== "string" || toolName.length === 0) return false;
  const override = config.toolOverrides?.[toolName] as
    | McpToolOverride
    | undefined;
  if (override && typeof override.enabled === "boolean") {
    return override.enabled;
  }
  return true; // par défaut tous activés
}

export function resolveRequireApproval(
  config: McpServerConfig,
  toolName: string
): McpApprovalPolicy {
  const override = config.toolOverrides?.[toolName] as
    | McpToolOverride
    | undefined;
  if (
    override?.requireApproval &&
    APPROVAL_POLICIES.has(override.requireApproval as McpApprovalPolicy)
  ) {
    return override.requireApproval as McpApprovalPolicy;
  }
  const serverPolicy = config.requireApproval as McpApprovalPolicy;
  return APPROVAL_POLICIES.has(serverPolicy) ? serverPolicy : "write_only";
}

function clampTimeout(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(
    MCP_MAX_TIMEOUT_MS,
    Math.max(MCP_MIN_TIMEOUT_MS, Math.floor(value))
  );
}

export function getEffectiveTimeout(
  config: McpServerConfig,
  fallbackMs = MCP_DEFAULT_TIMEOUT_MS
): number {
  return clampTimeout(
    typeof config.timeoutMs === "number" ? config.timeoutMs : Number.NaN,
    clampTimeout(fallbackMs, MCP_DEFAULT_TIMEOUT_MS)
  );
}

// Rate-limit distribué via `lib/ratelimit` (Redis + repli mémoire borné).
export async function checkRateLimit(
  serverId: string,
  limitPerMin: number
): Promise<void> {
  if (!Number.isFinite(limitPerMin) || limitPerMin <= 0) return;
  const normalizedLimit = Math.max(1, Math.floor(limitPerMin));
  const result = await checkKeyedRateLimit({
    key: `mcp:${serverId}`,
    limit: normalizedLimit,
    scope: "mcp",
    windowSeconds: 60,
  });
  if (!result.allowed) {
    throw new Error(
      `Rate limit dépassé (${normalizedLimit}/min) pour ce serveur MCP.`
    );
  }
}

/** Utile pour les tests et pour un worker qui recycle ses limites mémoire. */
export function clearMcpRateLimits(): void {
  void import("@/lib/ratelimit")
    .then((mod) => mod.clearKeyedRateLimitsForTests?.())
    .catch(() => undefined);
}

export function getFilteredTools(
  config: McpServerConfig,
  skillFilter?: string[] | null
): McpToolDefinition[] {
  const cache = Array.isArray(config.toolsCache)
    ? (config.toolsCache as McpToolDefinition[])
    : [];
  let filtered = cache.filter(
    (tool): tool is McpToolDefinition =>
      Boolean(tool) &&
      typeof tool === "object" &&
      typeof (tool as McpToolDefinition).name === "string" &&
      (tool as McpToolDefinition).name.length > 0 &&
      isToolEnabled(config, (tool as McpToolDefinition).name)
  );
  // Un filtre explicite, même vide, est une liste blanche : il ne doit pas
  // retomber silencieusement sur « tous les outils ».
  if (skillFilter !== undefined && skillFilter !== null) {
    const set = new Set(skillFilter);
    filtered = filtered.filter((tool) => set.has(tool.name));
  }
  return filtered;
}

// En-têtes interdits : les laisser passer laissait un serveur MCP distant (ou
// sa configuration) réécrire l'hôte de la requête, le framing du corps ou la
// connexion — un vecteur de SSRF/request-smuggling côté client HTTP.
const FORBIDDEN_MCP_HEADERS = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
]);

function validateHeaderName(name: string): void {
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
    throw new Error(`Nom d'en-tête MCP invalide : ${redactMcpText(name, 80)}.`);
  }
  if (FORBIDDEN_MCP_HEADERS.has(name.toLowerCase())) {
    throw new Error(`En-tête MCP interdit : ${redactMcpText(name, 80)}.`);
  }
}

function validateHeaderValue(name: string, value: unknown): string {
  if (typeof value !== "string" || value.length > 8192) {
    throw new Error(`Valeur d'en-tête MCP invalide : ${name}.`);
  }
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`Caractères de contrôle dans l'en-tête MCP : ${name}.`);
  }
  return value;
}

function stringAuthConfig(config: McpServerConfig): Record<string, string> {
  const raw = config.authConfig;
  if (raw === undefined) return {};
  if (!isStringRecord(raw)) {
    throw new Error("Configuration d'authentification MCP invalide.");
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key)) {
      throw new Error("Champ d'authentification MCP invalide.");
    }
    validateHeaderValue(`authConfig.${key}`, value);
  }
  return { ...raw };
}

/** Effectue le contrôle de cohérence transport/auth et construit les headers
 * runtime. Les valeurs restent côté serveur.
 */
export function buildMcpHeaders(
  config: McpServerConfig
): Record<string, string> {
  const authType = config.authType;
  if (
    !["none", "bearer", "basic", "oauth2", "custom_headers"].includes(authType)
  ) {
    throw new Error("Type d'authentification MCP non pris en charge.");
  }
  const headers: Record<string, string> = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
  };
  const configuredHeaders = config.headers ?? {};
  if (!isStringRecord(configuredHeaders)) {
    throw new Error("En-têtes MCP invalides.");
  }
  for (const [name, value] of Object.entries(configuredHeaders)) {
    validateHeaderName(name);
    headers[name] = validateHeaderValue(name, value);
  }
  const auth = stringAuthConfig(config);
  const hasAuthorization = Object.keys(headers).some(
    (name) => name.toLowerCase() === "authorization"
  );

  if (authType === "bearer" || authType === "oauth2") {
    if (hasAuthorization) {
      throw new Error(
        "Un en-tête Authorization manuel ne peut pas contourner le token MCP."
      );
    }
    if (!auth.token || /\s/.test(auth.token)) {
      throw new Error(
        authType === "oauth2"
          ? "Jeton OAuth MCP absent ou invalide : configurez-le avant l'appel."
          : "Jeton Bearer MCP absent ou invalide : configurez-le avant l'appel."
      );
    }
    headers.Authorization = `Bearer ${auth.token}`;
    return headers;
  }

  if (authType === "basic") {
    if (hasAuthorization) {
      throw new Error("Un en-tête Authorization manuel est ambigu pour Basic.");
    }
    if (!auth.username || !auth.password || auth.username.includes(":")) {
      throw new Error("Identifiants Basic MCP incomplets ou invalides.");
    }
    const credentials = Buffer.from(
      `${auth.username}:${auth.password}`,
      "utf8"
    ).toString("base64");
    headers.Authorization = `Basic ${credentials}`;
    return headers;
  }

  if (authType === "custom_headers") {
    // Les secrets kind=auth sont fusionnés dans headers par
    // mergeMcpSecrets. Les champs client OAuth ne sont pas des en-têtes.
    for (const [key, value] of Object.entries(auth)) {
      if (key === "clientId" || key === "clientSecret" || key === "tokenUrl") {
        continue;
      }
      validateHeaderName(key);
      headers[key] = validateHeaderValue(key, value);
    }
    if (
      Object.keys(headers).every(
        (key) => key === "Accept" || key === "Content-Type"
      )
    ) {
      throw new Error(
        "Authentification custom_headers sans en-tête personnalisé."
      );
    }
    return headers;
  }

  // none : aucun credential implicite ne doit être transporté par erreur.
  if (
    Object.keys(auth).length > 0 ||
    hasAuthorization ||
    Object.keys(config.headers ?? {}).some((name) => isMcpSecretKey(name))
  ) {
    throw new Error("Credentials présents avec authType=none.");
  }
  return headers;
}

function validateEnvMap(env: unknown): Record<string, string> {
  if (env === undefined) return {};
  if (!isStringRecord(env))
    throw new Error("Variables d'environnement MCP invalides.");
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key)) {
      throw new Error("Nom de variable d'environnement MCP invalide.");
    }
    validateHeaderValue(`env.${key}`, value);
    out[key] = value;
  }
  return out;
}

function validateRemoteUrl(raw: string | null | undefined): URL {
  if (!raw || raw.length > 4096) {
    throw new Error("URL MCP distante manquante ou trop longue.");
  }
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    throw new Error("URL MCP distante invalide.");
  }
  if (target.protocol !== "https:") {
    throw new Error("Le transport MCP distant exige HTTPS.");
  }
  if (target.username || target.password) {
    throw new Error("Les identifiants ne sont pas autorisés dans l'URL MCP.");
  }
  for (const [key, value] of target.searchParams.entries()) {
    if (looksLikeMcpSecret(key) || looksLikeMcpSecret(value)) {
      throw new Error("Un secret ne doit pas être placé dans l'URL MCP.");
    }
  }
  if (
    target.hash &&
    (looksLikeMcpSecret(target.hash) || target.hash.includes("="))
  ) {
    throw new Error("Un fragment/secret n'est pas autorisé dans l'URL MCP.");
  }
  return target;
}

/** Validation de base avant toute découverte ou tout appel sortant. */
export function hasUnresolvedArgSecretRef(arg: string): boolean {
  return /\$\{secret:arg:[A-Za-z0-9_-]+\}/.test(arg);
}

export function validateMcpConfig(config: McpServerConfig): void {
  if (!config || typeof config !== "object") {
    throw new Error("Configuration MCP invalide.");
  }
  if (!["sse", "http", "stdio", "websocket"].includes(config.transport)) {
    throw new Error("Transport MCP non pris en charge.");
  }
  if (config.transport === "websocket") {
    throw new Error(
      "Le transport WebSocket MCP n'est pas encore pris en charge."
    );
  }
  const env = validateEnvMap(config.env);
  // We validate the command/args even for discovery so a malformed stdio
  // configuration cannot be persisted and discovered later.
  if (config.transport === "stdio") {
    if (
      typeof config.command !== "string" ||
      config.command.length === 0 ||
      config.command.length > 256 ||
      /[\r\n\0;&|`$><]/.test(config.command)
    ) {
      throw new Error("Commande stdio non autorisée.");
    }
    const args = config.args ?? [];
    if (
      !Array.isArray(args) ||
      args.length > 64 ||
      args.some(
        (arg) =>
          typeof arg !== "string" || arg.length > 2000 || /[\r\n\0]/.test(arg)
      )
    ) {
      throw new Error("Arguments stdio trop volumineux ou non autorisés.");
    }
    if (args.some((arg) => hasUnresolvedArgSecretRef(arg))) {
      throw new Error(
        "Un secret d'argument MCP référencé est manquant ou non déchiffré."
      );
    }
  } else {
    validateRemoteUrl(config.url);
  }
  // Les credentials d'un serveur stdio sont des variables d'environnement ;
  // bearer décrit ici le type de secret et non un en-tête HTTP. On ne doit
  // donc pas exiger un token HTTP pour Brave/Notion/Stripe. Les auth HTTP
  // sont validées seulement pour les transports distants.
  void env;
  if (config.transport !== "stdio") buildMcpHeaders(config);
}

function normalizeCommandForPlatform(value: string): string {
  return process.platform === "win32" ? value.toLowerCase() : value;
}

function matchesRpcId(
  messageId: unknown,
  expectedId: string | number
): boolean {
  if (messageId === undefined || messageId === null) {
    return false;
  }
  return String(messageId) === String(expectedId);
}

function parseMcpResponse<T>(
  rawText: string,
  expectedId?: string | number
): McpJsonRpcResponse<T> {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as McpJsonRpcResponse<T>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Réponse MCP JSON invalide.");
    }
    if (expectedId !== undefined && !matchesRpcId(parsed.id, expectedId)) {
      throw new Error(
        "Réponse MCP reçue avec un identifiant JSON-RPC différent."
      );
    }
    return parsed;
  }

  // Support SSE (Server-Sent Events) : 'event: message\ndata: {...}\n\n'
  // Les notifications (sans `id`) ou réponses d'un autre appel sont ignorées.
  const lines = trimmed.split(/\r?\n/);
  let fallbackParsed: McpJsonRpcResponse<T> | null = null;
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine.startsWith("data:")) {
      continue;
    }
    const dataContent = trimmedLine.slice(5).trim();
    if (!dataContent) {
      continue;
    }
    try {
      const parsed = JSON.parse(dataContent) as McpJsonRpcResponse<T>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        continue;
      }
      const isRpcMessage =
        parsed.jsonrpc === "2.0" ||
        parsed.result !== undefined ||
        parsed.error !== undefined;
      if (!isRpcMessage) {
        continue;
      }
      if (expectedId !== undefined) {
        if (matchesRpcId(parsed.id, expectedId)) {
          return parsed;
        }
        continue;
      }
      fallbackParsed = parsed;
    } catch {
      // Continue to the next SSE data line.
    }
  }

  if (fallbackParsed) {
    return fallbackParsed;
  }

  throw new Error(
    `Réponse MCP non reconnue : ${redactMcpText(trimmed.slice(0, 200), 200)}`
  );
}

class McpHttpStatusError extends Error {
  readonly errorBody?: string;
  readonly status?: number;

  constructor(message: string, status?: number, errorBody?: string) {
    super(message);
    this.name = "McpHttpStatusError";
    this.status = status;
    this.errorBody = errorBody;
  }
}

function readResponseHeader(
  headers: Record<string, string> | undefined,
  name: string
): string | undefined {
  if (!headers) {
    return undefined;
  }
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

function shouldRetryWithInitialize(error: unknown): boolean {
  if (error instanceof McpHttpStatusError && error.status === 401) {
    return false;
  }
  const body =
    error instanceof McpHttpStatusError ? (error.errorBody ?? "") : "";
  const msg = `${redactMcpError(error)} ${body}`.toLowerCase();
  if (
    msg.includes("initializ") ||
    msg.includes("-32002") ||
    msg.includes("mcp-session-id") ||
    msg.includes("missing session") ||
    msg.includes("session not found") ||
    msg.includes("invalid session") ||
    msg.includes("no valid session")
  ) {
    return true;
  }
  return (
    error instanceof McpHttpStatusError &&
    error.status === 400 &&
    body.length === 0
  );
}

async function prepareOAuthServerConfig(
  config: McpServerConfig,
  forceRefresh = false
): Promise<McpServerConfig> {
  if (config.authType !== "oauth2" || !config.id || !config.userId) {
    return config;
  }
  const { ensureFreshMcpOAuthAccessToken } = await import("./oauth");
  const refreshed = await ensureFreshMcpOAuthAccessToken({
    forceRefresh,
    serverId: config.id,
    userId: config.userId,
  });
  if (!refreshed.ok) {
    throw new Error(refreshed.error);
  }
  return {
    ...config,
    authConfig: {
      ...(config.authConfig ?? {}),
      token: refreshed.accessToken,
    },
  };
}

async function sendHttpJsonRpc<T = unknown>(
  url: string,
  message: McpJsonRpcRequest | McpJsonRpcNotification,
  headers: Record<string, string>,
  timeoutMs = MCP_DEFAULT_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<{ result: T; sessionId?: string }> {
  const target = validateRemoteUrl(url);
  const origin = target.origin;
  // Tout en-tête autre que la négociation de contenu peut porter un secret
  // (X-API-Key, en-têtes custom_headers). Il ne doit jamais suivre une
  // redirection vers une autre origine.
  const sensitiveHeaders = Object.keys(headers).filter(
    (name) =>
      name.toLowerCase() !== "accept" && name.toLowerCase() !== "content-type"
  );
  const response = await safeFetchText(url, {
    // Le transport MCP exige HTTPS : une redirection vers `http:` est refusée
    // par le client sûr à CHAQUE saut, pas seulement sur l'URL initiale.
    allowedProtocols: ["https:"],
    body: JSON.stringify(message),
    headers,
    includeErrorBody: true,
    maxBytes: 1_000_000,
    maxRedirects: 3,
    method: "POST",
    sensitiveHeaders,
    signal,
    timeoutMs: clampTimeout(timeoutMs, MCP_DEFAULT_TIMEOUT_MS),
    tokenOriginAllowlist: [origin],
  });

  if (!response.ok) {
    const status = response.status ? ` (HTTP ${response.status})` : "";
    const detail = response.errorBody
      ? `${response.error || "réponse refusée"} — ${response.errorBody}`
      : response.error || "réponse refusée";
    throw new McpHttpStatusError(
      `Erreur serveur MCP${status}: ${redactMcpText(detail, 500)}`,
      response.status,
      response.errorBody
    );
  }

  const sessionId = readResponseHeader(response.headers, "mcp-session-id");
  if (!("id" in message)) {
    return { result: undefined as T, sessionId };
  }

  const data = parseMcpResponse<T>(response.text, message.id);
  if (data.error) {
    throw new Error(
      `MCP Error ${data.error.code}: ${redactMcpText(String(data.error.message ?? "erreur inconnue"), 500)}`
    );
  }

  return { result: data.result as T, sessionId };
}

type McpSessionClient = {
  request: <T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>
  ) => Promise<T>;
};

async function withHttpMcpSession<T>(
  url: string,
  config: McpServerConfig,
  timeoutMs: number,
  fn: (session: McpSessionClient) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  const baseHeaders = buildMcpHeaders(config);
  let sessionId: string | undefined;
  let initialized = false;

  const headersWithSession = () =>
    sessionId ? { ...baseHeaders, "Mcp-Session-Id": sessionId } : baseHeaders;

  const initializeSession = async () => {
    const initRes = await sendHttpJsonRpc(
      url,
      {
        id: makeRequestId("init"),
        jsonrpc: "2.0",
        method: "initialize",
        params: {
          capabilities: {},
          clientInfo: MCP_CLIENT_INFO,
          protocolVersion: MCP_PROTOCOL_VERSION,
        },
      },
      headersWithSession(),
      timeoutMs,
      signal
    );
    if (initRes.sessionId) {
      sessionId = initRes.sessionId;
    }
    await sendHttpJsonRpc(
      url,
      {
        jsonrpc: "2.0",
        method: "notifications/initialized",
      },
      headersWithSession(),
      timeoutMs,
      signal
    );
    initialized = true;
  };

  const session: McpSessionClient = {
    request: async <R = Record<string, unknown>>(
      method: string,
      params?: Record<string, unknown>
    ): Promise<R> => {
      const rpc: McpJsonRpcRequest = {
        id: makeRequestId(method.replace(/[^a-z0-9]/gi, "-")),
        jsonrpc: "2.0",
        method,
        ...(params === undefined ? {} : { params }),
      };
      try {
        const res = await sendHttpJsonRpc<R>(
          url,
          rpc,
          headersWithSession(),
          timeoutMs,
          signal
        );
        if (res.sessionId) {
          sessionId = res.sessionId;
        }
        return res.result;
      } catch (error) {
        if (
          !initialized &&
          !(error instanceof McpHttpStatusError && error.status === 401) &&
          shouldRetryWithInitialize(error)
        ) {
          try {
            await initializeSession();
            const retryRes = await sendHttpJsonRpc<R>(
              url,
              rpc,
              headersWithSession(),
              timeoutMs,
              signal
            );
            if (retryRes.sessionId) {
              sessionId = retryRes.sessionId;
            }
            return retryRes.result;
          } catch (retryError) {
            if (
              retryError instanceof McpHttpStatusError &&
              retryError.status === 401
            ) {
              throw retryError;
            }
            // Préserve l'erreur initiale, plus parlante pour l'appelant.
          }
        }
        throw error;
      }
    },
  };

  return fn(session);
}

/** Exécution d'une session MCP stdio (initialize → initialized → requêtes par id). */
async function withStdioMcpSession<T>(
  command: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs: number,
  fn: (session: McpSessionClient) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (
    typeof window !== "undefined" ||
    typeof process === "undefined" ||
    !process.versions?.node
  ) {
    throw new Error(
      "Le transport stdio est réservé à l'environnement serveur Node.js"
    );
  }
  if (process.env.MCP_STDIO_ENABLED !== "true") {
    throw new Error(
      "Le transport stdio est désactivé par la configuration serveur."
    );
  }
  if (!command || command.length > 256 || /[\r\n\0;&|`$><]/.test(command)) {
    throw new Error("Commande stdio non autorisée.");
  }
  if (
    args.length > 64 ||
    args.some((arg) => arg.length > 2000 || /[\r\n\0]/.test(arg))
  ) {
    throw new Error("Arguments stdio trop volumineux ou non autorisés.");
  }
  if (args.some((arg) => hasUnresolvedArgSecretRef(arg))) {
    throw new Error(
      "Un secret d'argument MCP référencé est manquant ou non déchiffré."
    );
  }

  const normalize = normalizeCommandForPlatform;
  const allowedCommands = new Set(
    (process.env.MCP_STDIO_ALLOWED_COMMANDS ?? "")
      .split(",")
      .map((value) => normalize(value.trim()))
      .filter(Boolean)
  );
  const commandName = command.split(/[\\/]/).pop() ?? command;
  // Défense en profondeur : la garde publique (`checkAllowStdio`) refuse déjà
  // ces interpréteurs, mais le transport ne doit jamais en dépendre.
  if (isGenericInterpreter(command)) {
    throw new Error(
      "Commande stdio générique interdite. Utilisez un wrapper MCP vérifié."
    );
  }
  // Chemin exécutable exact, jamais le basename : un binaire homonyme placé
  // dans un répertoire contrôlé ne doit pas hériter de l'autorisation.
  if (!allowedCommands.has(normalize(command))) {
    throw new Error("Commande stdio absente de l'allowlist serveur.");
  }

  const rawAllowedArgs = process.env.MCP_STDIO_ALLOWED_ARGS?.trim();
  if (rawAllowedArgs) {
    let allowedArgs: unknown;
    try {
      allowedArgs = JSON.parse(rawAllowedArgs);
    } catch {
      throw new Error("Allowlist d'arguments stdio invalide.");
    }
    const entry =
      allowedArgs &&
      typeof allowedArgs === "object" &&
      !Array.isArray(allowedArgs)
        ? ((allowedArgs as Record<string, unknown>)[command] ??
          (allowedArgs as Record<string, unknown>)[commandName])
        : allowedArgs;
    const same =
      Array.isArray(entry) &&
      entry.length === args.length &&
      entry.every((value, index) => value === args[index]);
    if (!same) {
      throw new Error(
        "Arguments stdio absents de l'allowlist exacte du serveur."
      );
    }
  }

  const normalizeEnvKey = (value: string) =>
    process.platform === "win32" ? value.toLowerCase() : value;
  const allowedEnvKeys = new Set(
    (process.env.MCP_STDIO_ALLOWED_ENV_KEYS ?? "")
      .split(",")
      .map((value) => normalizeEnvKey(value.trim()))
      .filter(Boolean)
  );
  if (
    Object.keys(env).some(
      (key) =>
        !allowedEnvKeys.has(normalizeEnvKey(key)) || isForbiddenStdioEnvKey(key)
    )
  ) {
    throw new Error("Variable d'environnement stdio non autorisée.");
  }

  if (signal?.aborted) {
    throw new Error("Appel MCP stdio annulé.");
  }

  if (isCloudflareRuntime()) {
    throw new Error(
      "Les serveurs MCP stdio ne sont pas pris en charge sur Cloudflare Workers. Utilisez un serveur MCP HTTP/SSE."
    );
  }

  const { spawn } = await import("node:child_process");
  const safeEnv: Record<string, string> = {
    PATH: process.env.PATH ?? process.env.Path ?? "",
  };
  for (const [key, value] of Object.entries(env)) {
    if (value.length > 4096) {
      throw new Error(
        `Variable d'environnement stdio trop volumineuse : ${redactMcpText(key, 80)}.`
      );
    }
    safeEnv[key] = value;
  }

  const proc = spawn(command, args, {
    env: safeEnv as NodeJS.ProcessEnv,
    shell: false,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  }) as ChildProcessWithoutNullStreams;

  let stdoutBuffer = "";
  let totalStdoutBytes = 0;
  let stderrData = "";
  let closed = false;
  let failureReason: Error | null = null;
  const pending = new Map<
    string,
    {
      reject: (error: Error) => void;
      resolve: (value: unknown) => void;
    }
  >();

  const rejectAllPending = (error: Error) => {
    failureReason = error;
    for (const entry of pending.values()) {
      entry.reject(error);
    }
    pending.clear();
  };

  const timer = setTimeout(() => {
    rejectAllPending(
      new Error(`Timeout d'exécution stdio (${timeoutMs / 1000}s)`)
    );
    proc.kill("SIGKILL");
  }, timeoutMs);

  const onAbort = () => {
    rejectAllPending(new Error("Appel MCP stdio annulé."));
    proc.kill("SIGTERM");
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  const handleLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) {
      return;
    }
    let parsed: McpJsonRpcResponse<unknown>;
    try {
      parsed = JSON.parse(line) as McpJsonRpcResponse<unknown>;
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return;
    }
    // Ignore les notifications (absence d'`id`) et les messages sans corrélation.
    if (parsed.id === undefined || parsed.id === null) {
      return;
    }
    const key = String(parsed.id);
    const waiter = pending.get(key);
    if (!waiter) {
      return;
    }
    pending.delete(key);
    if (parsed.error) {
      waiter.reject(
        new Error(
          redactMcpText(String(parsed.error?.message ?? "Erreur stdio"), 1000)
        )
      );
      return;
    }
    waiter.resolve(parsed.result);
  };

  proc.stdout.on("data", (chunk: Buffer) => {
    totalStdoutBytes += chunk.length;
    if (totalStdoutBytes > 1_000_000) {
      rejectAllPending(new Error("Réponse stdio trop volumineuse."));
      proc.kill("SIGKILL");
      return;
    }
    stdoutBuffer += chunk.toString("utf8");
    let newlineIndex = stdoutBuffer.indexOf("\n");
    while (newlineIndex >= 0) {
      const line = stdoutBuffer.slice(0, newlineIndex);
      stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
      handleLine(line);
      newlineIndex = stdoutBuffer.indexOf("\n");
    }
  });
  proc.stderr.on("data", (chunk: Buffer) => {
    stderrData = `${stderrData}${chunk.toString("utf8")}`.slice(0, 4000);
  });
  proc.on("error", (error: Error) => {
    closed = true;
    rejectAllPending(error);
  });
  proc.on("close", (code: number | null) => {
    closed = true;
    if (stdoutBuffer.trim()) {
      handleLine(stdoutBuffer);
      stdoutBuffer = "";
    }
    if (pending.size > 0) {
      const detail = stderrData ? `: ${redactMcpText(stderrData, 1000)}` : "";
      rejectAllPending(
        new Error(
          `Le processus stdio s'est terminé avec le code ${code}${detail}`
        )
      );
    }
  });

  const sendRaw = (
    payload: McpJsonRpcRequest | McpJsonRpcNotification
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      try {
        proc.stdin.write(`${JSON.stringify(payload)}\n`, (err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      } catch (error) {
        reject(
          error instanceof Error
            ? error
            : new Error("Écriture stdio impossible.")
        );
      }
    });

  const session: McpSessionClient = {
    request: <R = Record<string, unknown>>(
      method: string,
      params?: Record<string, unknown>
    ): Promise<R> => {
      if (failureReason) {
        return Promise.reject(failureReason);
      }
      if (closed) {
        return Promise.reject(new Error("Le processus stdio est déjà fermé."));
      }
      const id = makeRequestId(method.replace(/[^a-z0-9]/gi, "-"));
      return new Promise<R>((resolve, reject) => {
        pending.set(id, {
          reject,
          resolve: (value) => resolve(value as R),
        });
        void sendRaw({
          id,
          jsonrpc: "2.0",
          method,
          ...(params === undefined ? {} : { params }),
        }).catch((error) => {
          pending.delete(id);
          reject(
            error instanceof Error
              ? error
              : new Error("Écriture stdio impossible.")
          );
        });
      });
    },
  };

  try {
    await session.request("initialize", {
      capabilities: {},
      clientInfo: MCP_CLIENT_INFO,
      protocolVersion: MCP_PROTOCOL_VERSION,
    });
    await sendRaw({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    return await fn(session);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    try {
      proc.stdin.end();
    } catch {
      // stdin déjà fermé.
    }
    if (!closed) {
      proc.kill("SIGTERM");
      const killTimer = setTimeout(() => {
        if (!closed) {
          proc.kill("SIGKILL");
        }
      }, 500);
      killTimer.unref?.();
    }
  }
}

async function listAllToolsPaginated(
  session: McpSessionClient
): Promise<McpToolDefinition[]> {
  const tools: McpToolDefinition[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;

  for (let pageIndex = 0; pageIndex < MCP_MAX_TOOL_PAGES; pageIndex += 1) {
    const result = await session.request<{
      nextCursor?: unknown;
      tools?: McpToolDefinition[];
    }>("tools/list", cursor ? { cursor } : {});
    if (Array.isArray(result?.tools)) {
      tools.push(...result.tools);
    }
    const nextCursor =
      typeof result?.nextCursor === "string" && result.nextCursor.length > 0
        ? result.nextCursor
        : undefined;
    if (!nextCursor || seenCursors.has(nextCursor)) {
      break;
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return tools;
}

function makeRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Récupère la liste paginée des outils exposés par le serveur MCP. */
export async function fetchMcpTools(
  config: McpServerConfig,
  prefs?: McpRuntimePrefs | null
): Promise<McpToolDefinition[]> {
  assertMcpRuntimeEnabled(config, prefs);
  let effectiveConfig = await prepareOAuthServerConfig(config, false);
  validateMcpConfig(effectiveConfig);
  const timeout = getEffectiveTimeout(effectiveConfig);

  if (effectiveConfig.transport === "stdio") {
    checkAllowStdio(effectiveConfig, prefs);
    if (!effectiveConfig.command)
      throw new Error("Commande manquante pour le transport stdio");
    return withStdioMcpSession(
      effectiveConfig.command,
      effectiveConfig.args ?? [],
      effectiveConfig.env ?? {},
      timeout,
      (session) => listAllToolsPaginated(session)
    );
  }

  const targetUrl = effectiveConfig.url;
  if (!targetUrl) throw new Error("URL manquante pour le serveur MCP");
  const builtinBridge = resolveBuiltinHttpBridge(effectiveConfig);
  if (builtinBridge) {
    return listBuiltinBridgeTools(builtinBridge, effectiveConfig);
  }

  const executeHttpList = (cfg: McpServerConfig) =>
    withHttpMcpSession(targetUrl, cfg, timeout, (session) =>
      listAllToolsPaginated(session)
    );

  try {
    return await executeHttpList(effectiveConfig);
  } catch (error) {
    if (
      error instanceof McpHttpStatusError &&
      error.status === 401 &&
      effectiveConfig.authType === "oauth2" &&
      effectiveConfig.id &&
      effectiveConfig.userId
    ) {
      effectiveConfig = await prepareOAuthServerConfig(effectiveConfig, true);
      validateMcpConfig(effectiveConfig);
      return await executeHttpList(effectiveConfig);
    }
    throw error;
  }
}

/** Appelle un outil spécifique sur le serveur MCP. */
export async function callMcpTool(
  config: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  prefs?: McpRuntimePrefs | null,
  signal?: AbortSignal
): Promise<McpToolCallResult> {
  assertMcpRuntimeEnabled(config, prefs);
  if (!isToolEnabled(config, toolName)) {
    throw new Error(
      `Outil "${redactMcpText(toolName, 120)}" désactivé pour ce serveur MCP.`
    );
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Arguments d'appel MCP invalides.");
  }
  let effectiveConfig = await prepareOAuthServerConfig(config, false);
  validateMcpConfig(effectiveConfig);
  if (effectiveConfig.id)
    await checkRateLimit(
      effectiveConfig.id,
      effectiveConfig.rateLimitPerMin ?? 60
    );

  const timeout = getEffectiveTimeout(effectiveConfig);
  if (effectiveConfig.transport === "stdio") {
    checkAllowStdio(effectiveConfig, prefs);
    if (!effectiveConfig.command) throw new Error("Commande stdio manquante");
    return withStdioMcpSession(
      effectiveConfig.command,
      effectiveConfig.args ?? [],
      effectiveConfig.env ?? {},
      timeout,
      (session) =>
        session.request<McpToolCallResult>("tools/call", {
          arguments: args,
          name: toolName,
        }),
      signal
    );
  }

  const targetUrl = effectiveConfig.url;
  if (!targetUrl) throw new Error("URL du serveur MCP manquante");
  const builtinBridge = resolveBuiltinHttpBridge(effectiveConfig);
  if (builtinBridge) {
    return callBuiltinBridgeTool(
      builtinBridge,
      effectiveConfig,
      toolName,
      args,
      timeout
    );
  }

  const executeHttpCall = (cfg: McpServerConfig) =>
    withHttpMcpSession(
      targetUrl,
      cfg,
      timeout,
      (session) =>
        session.request<McpToolCallResult>("tools/call", {
          arguments: args,
          name: toolName,
        }),
      signal
    );

  try {
    return await executeHttpCall(effectiveConfig);
  } catch (error) {
    if (
      error instanceof McpHttpStatusError &&
      error.status === 401 &&
      effectiveConfig.authType === "oauth2" &&
      effectiveConfig.id &&
      effectiveConfig.userId
    ) {
      effectiveConfig = await prepareOAuthServerConfig(effectiveConfig, true);
      validateMcpConfig(effectiveConfig);
      return await executeHttpCall(effectiveConfig);
    }
    throw error;
  }
}

/** Teste la connexion à un serveur MCP et découvre ses outils. */
export async function testMcpConnection(
  config: McpServerConfig,
  prefs?: McpRuntimePrefs | null
): Promise<{
  message: string;
  success: boolean;
  tools: McpToolDefinition[];
  toolsCount: number;
}> {
  try {
    const tools = await fetchMcpTools(config, prefs);
    const safeTools = redactMcpValue(tools) as McpToolDefinition[];
    return {
      message: `Connexion réussie ! ${safeTools.length} outil(s) détecté(s).`,
      success: true,
      tools: safeTools,
      toolsCount: safeTools.length,
    };
  } catch (error: unknown) {
    return {
      message: `Échec de la connexion : ${redactMcpError(error)}`,
      success: false,
      tools: [],
      toolsCount: 0,
    };
  }
}
