import { safeFetchText } from "@/lib/web/safe-fetch";
import { redactMcpText } from "./redaction";
import type {
  McpServerConfig,
  McpToolCallResult,
  McpToolDefinition,
} from "./types";

/**
 * Pont MCP HTTP intégré pour Brave Search.
 *
 * Permet d'installer et d'exécuter le modèle MCP `brave-search`
 * (`https://mcp.search.brave.com/mcp`) en transport HTTP standard avec son
 * jeton personnel chiffré, sans dépendre d'une commande `npx` stdio ni d'un
 * flux OAuth interactif bloquant.
 */

const BRAVE_MCP_URL = "https://mcp.search.brave.com/mcp";

const BRAVE_TOOLS: McpToolDefinition[] = [
  {
    description:
      "Recherche web Brave Search : pages web, titres, URLs et extraits pertinents.",
    inputSchema: {
      properties: {
        count: {
          description: "Nombre de résultats (1 à 20, défaut 10).",
          maximum: 20,
          minimum: 1,
          type: "number",
        },
        query: {
          description: "Requête de recherche web.",
          type: "string",
        },
      },
      required: ["query"],
      type: "object",
    },
    name: "brave_web_search",
  },
  {
    description: "Recherche d'actualités récentes via l'API Brave News Search.",
    inputSchema: {
      properties: {
        count: {
          description: "Nombre d'articles (1 à 20, défaut 10).",
          maximum: 20,
          minimum: 1,
          type: "number",
        },
        query: {
          description: "Sujet ou mots-clés d'actualité.",
          type: "string",
        },
      },
      required: ["query"],
      type: "object",
    },
    name: "brave_news_search",
  },
];

export type BuiltinMcpBridgeKind = "brave-search";

export function resolveBuiltinHttpBridge(
  config: Pick<McpServerConfig, "url">
): BuiltinMcpBridgeKind | null {
  const rawUrl = config.url?.trim().replace(/\/+$/, "");
  if (!rawUrl) return null;
  if (rawUrl === BRAVE_MCP_URL) return "brave-search";
  return null;
}

function resolveBearerOrEnvToken(
  config: McpServerConfig,
  envKey: string,
  headerKey?: string
): string {
  const auth = config.authConfig as Record<string, unknown> | undefined;
  const fromAuth = typeof auth?.token === "string" ? auth.token.trim() : "";
  if (fromAuth) return fromAuth;

  if (headerKey && config.headers) {
    for (const [k, v] of Object.entries(config.headers)) {
      if (k.toLowerCase() === headerKey.toLowerCase() && v.trim()) {
        return v.trim();
      }
    }
  }

  const fromEnv = config.env?.[envKey]?.trim() ?? "";
  if (fromEnv) return fromEnv;

  throw new Error(
    "Jeton MCP absent ou invalide : configurez-le dans la fiche du serveur avant l'appel."
  );
}

export async function listBuiltinBridgeTools(
  _kind: BuiltinMcpBridgeKind,
  config: McpServerConfig
): Promise<McpToolDefinition[]> {
  resolveBearerOrEnvToken(config, "BRAVE_API_KEY", "X-Subscription-Token");
  return BRAVE_TOOLS;
}

export async function callBuiltinBridgeTool(
  _kind: BuiltinMcpBridgeKind,
  config: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs: number
): Promise<McpToolCallResult> {
  return callBraveTool(config, toolName, args, timeoutMs);
}

async function callBraveTool(
  config: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs: number
): Promise<McpToolCallResult> {
  const token = resolveBearerOrEnvToken(
    config,
    "BRAVE_API_KEY",
    "X-Subscription-Token"
  );
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) {
    throw new Error("Le paramètre « query » est requis pour Brave Search.");
  }
  const rawCount = Number(args.count ?? 10);
  const count = Number.isFinite(rawCount)
    ? Math.min(20, Math.max(1, Math.floor(rawCount)))
    : 10;

  const endpoint =
    toolName === "brave_news_search"
      ? "https://api.search.brave.com/res/v1/news/search"
      : "https://api.search.brave.com/res/v1/web/search";

  const url = new URL(endpoint);
  url.searchParams.set("q", query.slice(0, 400));
  url.searchParams.set("count", String(count));

  const res = await safeFetchText(url.toString(), {
    headers: {
      Accept: "application/json",
      "X-Subscription-Token": token,
    },
    maxBytes: 1_000_000,
    maxRedirects: 1,
    method: "GET",
    sensitiveHeaders: ["X-Subscription-Token"],
    timeoutMs,
    tokenOriginAllowlist: ["https://api.search.brave.com"],
  });

  if (!res.ok) {
    throw new Error(
      `Erreur Brave Search (HTTP ${res.status ?? 500}) : ${redactMcpText(res.error || "requête refusée", 300)}`
    );
  }

  let parsed: any = {};
  try {
    parsed = JSON.parse(res.text);
  } catch {
    throw new Error("Réponse JSON Brave Search invalide.");
  }

  const rawItems: any[] =
    toolName === "brave_news_search"
      ? Array.isArray(parsed?.results)
        ? parsed.results
        : []
      : Array.isArray(parsed?.web?.results)
        ? parsed.web.results
        : [];

  const items = rawItems.slice(0, count).map((item) => ({
    description: String(item?.description ?? "").slice(0, 400),
    title: String(item?.title ?? "").slice(0, 200),
    url: String(item?.url ?? "").slice(0, 500),
  }));

  return {
    content: [
      {
        text: JSON.stringify({ count: items.length, results: items }, null, 2),
        type: "text",
      },
    ],
    isError: false,
  };
}
