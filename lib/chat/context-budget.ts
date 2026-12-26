import { estimateTokensFromText } from "@/lib/ai/usage-accounting";

/**
 * Calcul pur et partagé (client + serveur) du budget de contexte, des jetons
 * estimés et du seuil d'auto-compaction pour Chat, Agent et Plan.
 *
 * Synchronisé dynamiquement avec la fenêtre réelle du modèle sélectionné
 * (`model.maxContext` : 1 M, 256 k, 128 k, etc.).
 */

export const DEFAULT_CONTEXT_WINDOW = 131_072;
export const DEFAULT_AUTO_COMPACT_THRESHOLD_PCT = 80;
export const AUTO_COMPACT_MIN_PCT = 50;
export const AUTO_COMPACT_MAX_PCT = 95;
export const CHARS_PER_TOKEN_ESTIMATE = 4;

export type ContextSegmentKey =
  "system" | "tools" | "rules" | "skills" | "mcp" | "conversation";

export type ContextSegment = {
  color: string;
  key: ContextSegmentKey;
  label: string;
  tokens: number;
};

export type ContextBreakdown = {
  autoCompactEnabled: boolean;
  autoCompactThresholdPct: number;
  autoCompactThresholdTokens: number;
  compactedCount: number;
  compactedTokens: number;
  contextWindow: number;
  contextWindowEstimated: boolean;
  cumulativeTokens: number;
  maxMessageChars: number;
  messageChars: number;
  segments: ContextSegment[];
  shouldAutoCompact: boolean;
  usedPct: number;
  usedTokens: number;
};

export function clampAutoCompactThresholdPct(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_AUTO_COMPACT_THRESHOLD_PCT;
  }
  return Math.min(
    AUTO_COMPACT_MAX_PCT,
    Math.max(AUTO_COMPACT_MIN_PCT, Math.round(num))
  );
}

/**
 * Résout la fenêtre de contexte exacte du modèle sélectionné depuis le
 * catalogue (`maxContext`), avec repli honnête sur `DEFAULT_CONTEXT_WINDOW`.
 */
export function resolveModelContextWindow(params: {
  explicitContextWindow?: number | null;
  modelId: string;
  models?: ReadonlyArray<{ id: string; maxContext?: number | null }>;
}): { contextWindow: number; estimated: boolean } {
  if (
    typeof params.explicitContextWindow === "number" &&
    Number.isFinite(params.explicitContextWindow) &&
    params.explicitContextWindow > 0
  ) {
    return {
      contextWindow: Math.round(params.explicitContextWindow),
      estimated: false,
    };
  }
  const match = params.models?.find((m) => m.id === params.modelId);
  if (
    typeof match?.maxContext === "number" &&
    Number.isFinite(match.maxContext) &&
    match.maxContext > 0
  ) {
    return { contextWindow: Math.round(match.maxContext), estimated: false };
  }
  return { contextWindow: DEFAULT_CONTEXT_WINDOW, estimated: true };
}

/**
 * Formate un nombre de jetons en notation française lisible (`1 M`, `800 k`,
 * `4,9 k`, `110`).
 */
export function formatTokenCountFr(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens));
  if (safe >= 1_000_000) {
    const val = safe / 1_000_000;
    return val % 1 === 0 || safe === 1_048_576
      ? `${Math.round(val)} M`
      : `${val.toFixed(1).replace(".", ",")} M`;
  }
  if (safe >= 1000) {
    const val = safe / 1000;
    return val >= 100 || Math.abs(val - Math.round(val)) < 0.05
      ? `${Math.round(val)} k`
      : `${val.toFixed(1).replace(".", ",")} k`;
  }
  return String(safe);
}

export function formatExactNumberFr(value: number): string {
  return Math.max(0, Math.round(value)).toLocaleString("fr-FR");
}

export function computeAutoCompactThresholdTokens(
  contextWindow: number,
  thresholdPct = DEFAULT_AUTO_COMPACT_THRESHOLD_PCT
): number {
  const pct = clampAutoCompactThresholdPct(thresholdPct);
  const raw = Math.round((Math.max(1, contextWindow) * pct) / 100);
  // Pour les fenêtres 1 M (1 048 576), arrondi propre lisible (ex. 800 k à 80 %).
  if (contextWindow >= 1_000_000 && pct === 80) {
    return 800_000;
  }
  return raw;
}

export function estimateCharsToTokens(text: string): number {
  return estimateTokensFromText(text);
}

/**
 * Extrait le texte utile des `parts` d'un message pour le calcul du contexte
 * et la compaction, y compris les cartes `data-deep-research`.
 */
export function extractContextTextFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return "";
  }
  const chunks: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") {
      continue;
    }
    const rec = part as Record<string, unknown>;
    if (rec.type === "text" && typeof rec.text === "string") {
      chunks.push(rec.text);
    } else if (
      typeof rec.type === "string" &&
      rec.type.startsWith("tool-") &&
      rec.output !== undefined
    ) {
      chunks.push(JSON.stringify(rec.output).slice(0, 600));
    } else if (
      rec.type === "data-deep-research" &&
      rec.data &&
      typeof rec.data === "object"
    ) {
      const data = rec.data as Record<string, unknown>;
      const query = typeof data.query === "string" ? data.query.trim() : "";
      if (query) {
        const status =
          typeof data.status === "string" && data.status.trim()
            ? ` (${data.status.trim()})`
            : "";
        chunks.push(`Recherche approfondie : ${query}${status}`);
      }
    }
  }
  return chunks.join("\n").trim();
}

export function hasNonEmptyTextPart(parts: unknown): boolean {
  if (!Array.isArray(parts)) {
    return false;
  }
  return parts.some(
    (part) =>
      Boolean(part) &&
      typeof part === "object" &&
      (part as Record<string, unknown>).type === "text" &&
      typeof (part as Record<string, unknown>).text === "string" &&
      ((part as Record<string, unknown>).text as string).trim().length > 0
  );
}

/**
 * Estime la part de contexte portée par un job Deep Research sans double
 * comptage lorsque le rapport final est déjà présent dans le message assistant.
 */
export function estimateDeepResearchSnapshotTokens(params: {
  angles?: ReadonlyArray<{
    queries?: readonly string[] | null;
    question?: string | null;
    title?: string | null;
  }>;
  documentContent?: string | null;
  hasReportInMessage: boolean;
  includeQueryFallback?: boolean;
  query?: string | null;
  sources?: ReadonlyArray<{
    contentExcerpt?: string | null;
    snippet?: string | null;
    title?: string | null;
  }>;
}): number {
  if (params.hasReportInMessage) {
    return 0;
  }
  const docText = params.documentContent?.trim();
  if (docText) {
    return estimateTokensFromText(docText);
  }
  let total = 0;
  for (const angle of params.angles ?? []) {
    const text = [angle.title, angle.question, ...(angle.queries ?? [])]
      .filter((item): item is string => Boolean(item?.trim()))
      .join("\n");
    total += estimateTokensFromText(text);
  }
  for (const source of params.sources ?? []) {
    const body = source.contentExcerpt?.trim() || source.snippet?.trim() || "";
    const text = [source.title, body]
      .filter((item): item is string => Boolean(item?.trim()))
      .join("\n");
    total += estimateTokensFromText(text);
  }
  if (total === 0 && params.includeQueryFallback && params.query?.trim()) {
    return estimateTokensFromText(params.query.trim());
  }
  return total;
}

export function computeContextBreakdown(params: {
  autoCompactEnabled?: boolean;
  autoCompactThresholdPct?: number;
  compactedCount?: number;
  compactedTokens?: number;
  contextWindow: number;
  contextWindowEstimated?: boolean;
  conversationTokens: number;
  cumulativeTokens?: number;
  draftText?: string;
  mcpTokens?: number;
  rulesTokens?: number;
  skillsTokens?: number;
  systemTokens?: number;
  toolsTokens?: number;
}): ContextBreakdown {
  const windowTokens = Math.max(4096, Math.round(params.contextWindow));
  const autoCompactEnabled = params.autoCompactEnabled !== false;
  const thresholdPct = clampAutoCompactThresholdPct(
    params.autoCompactThresholdPct ?? DEFAULT_AUTO_COMPACT_THRESHOLD_PCT
  );
  const thresholdTokens = computeAutoCompactThresholdTokens(
    windowTokens,
    thresholdPct
  );
  const draftText = params.draftText ?? "";
  const draftTokens = draftText ? estimateCharsToTokens(draftText) : 0;

  const systemTokens = Math.max(0, Math.round(params.systemTokens ?? 2500));
  const toolsTokens = Math.max(0, Math.round(params.toolsTokens ?? 0));
  const rulesTokens = Math.max(0, Math.round(params.rulesTokens ?? 0));
  const skillsTokens = Math.max(0, Math.round(params.skillsTokens ?? 0));
  const mcpTokens = Math.max(0, Math.round(params.mcpTokens ?? 0));
  const conversationTokens =
    Math.max(0, Math.round(params.conversationTokens)) + draftTokens;

  const segments: ContextSegment[] = [
    {
      color: "#8a8f98",
      key: "system",
      label: "Prompt système",
      tokens: systemTokens,
    },
    {
      color: "#a78bfa",
      key: "tools",
      label: "Définitions d'outils",
      tokens: toolsTokens,
    },
    {
      color: "#10b981",
      key: "rules",
      label: "Règles",
      tokens: rulesTokens,
    },
    {
      color: "#f59e0b",
      key: "skills",
      label: "Skills",
      tokens: skillsTokens,
    },
    {
      color: "#ec4899",
      key: "mcp",
      label: "MCP & outils dynamiques",
      tokens: mcpTokens,
    },
    {
      color: "#f97316",
      key: "conversation",
      label: "Conversation",
      tokens: conversationTokens,
    },
  ];

  const usedTokens = segments.reduce((sum, s) => sum + s.tokens, 0);
  const usedPct = Math.min(100, Math.round((usedTokens / windowTokens) * 100));

  return {
    autoCompactEnabled,
    autoCompactThresholdPct: thresholdPct,
    autoCompactThresholdTokens: thresholdTokens,
    compactedCount: params.compactedCount ?? 0,
    compactedTokens: params.compactedTokens ?? 0,
    contextWindow: windowTokens,
    contextWindowEstimated: Boolean(params.contextWindowEstimated),
    cumulativeTokens: Math.max(0, Math.round(params.cumulativeTokens ?? 0)),
    maxMessageChars: windowTokens,
    messageChars: draftText.length,
    segments,
    shouldAutoCompact: autoCompactEnabled && usedTokens >= thresholdTokens,
    usedPct,
    usedTokens,
  };
}
