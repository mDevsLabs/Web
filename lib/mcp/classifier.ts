import { getMcpTemplate } from "@/lib/mcp-templates/catalog";
import { resolveBuiltinHttpBridge } from "./builtin-http-bridge";
import { redactMcpText } from "./redaction";
import type {
  McpActionType,
  McpApprovalPolicy,
  McpToolAnnotations,
} from "./types";

export type McpServerTrustInput = {
  id?: string | null;
  templateId?: string | null;
  transport?: string | null;
  url?: string | null;
};

export type McpClassifyOptions = {
  /** Vrai uniquement si le serveur fait partie d'une allowlist de confiance. */
  trustedServer?: boolean;
};

export type McpExecutionDecisionLog = {
  actionType: McpActionType;
  approvedByUser?: boolean;
  decision: "allow" | "ask";
  policy: McpApprovalPolicy;
  readOnlyHint: boolean;
  serverId?: string | null;
  serverName?: string | null;
  stage: "prepare" | "execute";
  toolName: string;
  trustedServer: boolean;
};

function normalizeTrustedUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, "") || "";
    return `${parsed.origin.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return trimmed.replace(/\/+$/, "").toLowerCase();
  }
}

function readTrustedServerAllowlist(): Set<string> {
  const raw = process.env.MCP_TRUSTED_READONLY_SERVERS ?? "";
  return new Set(
    raw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
  );
}

/**
 * Détermine si un serveur MCP appartient à l'allowlist de confiance autorisant
 * la prise en compte de `readOnlyHint: true`. Tout serveur tiers / personnalisé
 * retourne `false` (fail-closed : approbation `ask` requise).
 */
export function isTrustedMcpServer(server: McpServerTrustInput): boolean {
  if (resolveBuiltinHttpBridge({ url: server.url ?? null }) !== null) {
    return true;
  }

  const normalizedUrl = normalizeTrustedUrl(server.url);
  const allowlist = readTrustedServerAllowlist();
  if (server.id && allowlist.has(server.id.trim())) {
    return true;
  }
  if (server.templateId && allowlist.has(server.templateId.trim())) {
    return true;
  }
  if (normalizedUrl) {
    for (const entry of allowlist) {
      if (normalizeTrustedUrl(entry) === normalizedUrl) {
        return true;
      }
    }
  }

  if (server.templateId) {
    const template = getMcpTemplate(server.templateId);
    if (template && template.activation === "ready" && template.url) {
      const tplUrl = normalizeTrustedUrl(template.url);
      if (tplUrl && normalizedUrl === tplUrl) {
        return true;
      }
    }
  }

  return false;
}

/** Journalise sans secret chaque décision d'autorisation / exécution MCP. */
export function logMcpExecutionDecision(entry: McpExecutionDecisionLog): void {
  const safeServer = redactMcpText(
    entry.serverName ?? entry.serverId ?? "inconnu",
    120
  );
  const safeTool = redactMcpText(entry.toolName, 160);
  console.info(
    `[mcp:decision] stage=${entry.stage} decision=${entry.decision} trusted=${entry.trustedServer} action=${entry.actionType} policy=${entry.policy} readOnlyHint=${entry.readOnlyHint} approvedByUser=${Boolean(entry.approvedByUser)} server=${safeServer} tool=${safeTool}`
  );
}

const DELETE_ACTION_WORDS = new Set([
  "cancel",
  "delete",
  "destroy",
  "drop",
  "erase",
  "purge",
  "remove",
  "revoke",
  "truncate",
  "unlink",
]);

const WRITE_ACTION_WORDS = new Set([
  "add",
  "append",
  "create",
  "edit",
  "insert",
  "modify",
  "patch",
  "post",
  "publish",
  "push",
  "save",
  "send",
  "set",
  "update",
  "write",
]);

const EXECUTE_ACTION_WORDS = new Set([
  "bash",
  "command",
  "eval",
  "exec",
  "execute",
  "invoke",
  "run",
  "shell",
  "trigger",
]);

const READ_ACTION_WORDS = new Set([
  "check",
  "describe",
  "fetch",
  "find",
  "get",
  "inspect",
  "list",
  "query",
  "read",
  "search",
  "show",
  "view",
]);

/** Découpe un nom d'outil snake_case / kebab-case / camelCase en mots entiers. */
export function tokenizeToolName(toolName: string): string[] {
  return toolName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Classification d'un outil MCP.
 *
 * Les annotations MCP priment. Sans annotation décisive, on ne découpe que le
 * NOM de l'outil en mots entiers (snake_case et camelCase) afin d'éviter les
 * faux positifs sur les sous-chaînes (`settings`, `datasets`, `address`,
 * `posts`, `dropdowns`) et dans la description. À défaut de preuve de lecture
 * seule par un serveur de confiance, l'outil reste classé « other » (fail-closed).
 */
export function classifyToolAction(
  toolName: string,
  _description?: string,
  annotations?: McpToolAnnotations,
  options?: McpClassifyOptions
): McpActionType {
  if (annotations?.destructiveHint === true) {
    return "delete";
  }
  if (annotations?.readOnlyHint === false) {
    // Le serveur déclare explicitement que l'outil modifie l'état.
    return "write";
  }
  const words = tokenizeToolName(toolName);

  // 1. Suppression / Destructif
  if (words.some((word) => DELETE_ACTION_WORDS.has(word))) {
    return "delete";
  }

  // 2. Écriture / Modification / Création
  if (words.some((word) => WRITE_ACTION_WORDS.has(word))) {
    return "write";
  }

  // 3. Exécution de commande ou de script
  if (words.some((word) => EXECUTE_ACTION_WORDS.has(word))) {
    return "execute";
  }

  // 4. Lecture / Consultation — uniquement si le serveur appartient à
  // l'allowlist de confiance ET a déclaré la lecture seule.
  if (
    options?.trustedServer === true &&
    annotations?.readOnlyHint === true &&
    words.some((word) => READ_ACTION_WORDS.has(word))
  ) {
    return "read";
  }

  // Inconnu : fail-closed, jamais une lecture présumée.
  return "other";
}

/**
 * Détermine si un outil MCP nécessite l'approbation explicite de l'utilisateur
 * en fonction de la politique configurée pour le serveur.
 */
export function needsApproval(
  policy: McpApprovalPolicy,
  actionType: McpActionType,
  annotations?: McpToolAnnotations,
  options?: McpClassifyOptions
): boolean {
  // Un serveur MCP tiers hors allowlist reste toujours soumis à approbation
  // explicite (`ask`), même s'il auto-déclare `readOnlyHint: true`.
  if (options?.trustedServer !== true) {
    return true;
  }
  // Une surcharge « always_allow » ne peut jamais couvrir un outil destructif
  // ou dont la lecture seule n'est pas prouvée par le serveur.
  if (annotations?.destructiveHint === true) {
    return true;
  }
  if (policy === "always_allow") {
    return actionType !== "read";
  }
  if (policy === "ask_permission") {
    return true;
  }
  if (policy === "write_only") {
    return actionType !== "read";
  }
  return true;
}
