import { generateText, type LanguageModel } from "ai";

export const TITLE_FALLBACK_MODEL_ID = "mai-2.5-omni";
export const TITLE_GENERATION_TIMEOUT_MS = 12_000;

export type TitleUsageReport = {
  modelId: string;
  usage: Record<string, unknown>;
};

const FORBIDDEN_GENERIC_TITLES = new Set([
  "new conversation",
  "nouvelle discussion",
  "sans titre",
  "untitled",
]);

/**
 * Nettoie un titre renvoyé par un LLM (supprime les balises `<think>`,
 * guillemets, préfixes et titres génériques interdits).
 */
export function sanitizeGeneratedTitle(rawText: string): string | null {
  const withoutThinking = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .trim();

  const firstLine =
    withoutThinking
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";

  const cleaned = firstLine
    .replace(/^(?:titre|title)\s*:\s*/i, "")
    .replace(/^[#*"'«»\s-]+/, "")
    .replace(/["'«»#]+$/, "")
    .trim();

  if (!cleaned) {
    return null;
  }
  if (FORBIDDEN_GENERIC_TITLES.has(cleaned.toLowerCase())) {
    return null;
  }
  return cleaned.length > 60 ? cleaned.slice(0, 60).trim() : cleaned;
}

export function buildFallbackTitleFromUserText(userText: string): string {
  const trimmed = userText
    .replace(/^[#*"\s]+/, "")
    .slice(0, 60)
    .trim();
  return trimmed || "Nouvelle discussion";
}

/**
 * Génère un titre court avec le modèle actif de la conversation, puis tente un
 * repli sur `mai-2.5-omni` si le premier modèle échoue ou renvoie un résultat vide.
 */
export async function generateConversationTitleWithModel(params: {
  abortSignal?: AbortSignal;
  assistantText: string;
  generate?: typeof generateText;
  instructions: string;
  modelId?: string | null;
  onUsage?: (report: TitleUsageReport) => Promise<void> | void;
  resolveModel: (targetModelId: string) => LanguageModel;
  timeoutMs?: number;
  userText: string;
}): Promise<string> {
  const fallbackTitle = buildFallbackTitleFromUserText(params.userText);
  const runGenerate = params.generate ?? generateText;
  const timeoutMs = params.timeoutMs ?? TITLE_GENERATION_TIMEOUT_MS;
  const combined = params.assistantText
    ? `Utilisateur: ${params.userText}\nAssistant (début): ${params.assistantText}`
    : params.userText;
  const prompt = combined.slice(0, 2000);

  const candidates: string[] = [];
  const primary = params.modelId?.trim();
  if (primary) {
    candidates.push(primary);
  }
  if (primary?.toLowerCase() !== TITLE_FALLBACK_MODEL_ID) {
    candidates.push(TITLE_FALLBACK_MODEL_ID);
  }

  for (const candidateModelId of candidates) {
    if (params.abortSignal?.aborted) {
      break;
    }
    const timeoutController = new AbortController();
    const timeoutTimer = setTimeout(() => {
      timeoutController.abort(
        new DOMException(
          `Délai de génération de titre dépassé (${timeoutMs} ms).`,
          "TimeoutError"
        )
      );
    }, timeoutMs);
    const attemptSignal = params.abortSignal
      ? AbortSignal.any([params.abortSignal, timeoutController.signal])
      : timeoutController.signal;
    try {
      const result = await runGenerate({
        abortSignal: attemptSignal,
        instructions: params.instructions,
        model: params.resolveModel(candidateModelId),
        prompt,
      });
      const rawUsage =
        (result as { totalUsage?: unknown; usage?: unknown }).totalUsage ??
        (result as { usage?: unknown }).usage;
      if (
        rawUsage &&
        typeof rawUsage === "object" &&
        typeof params.onUsage === "function"
      ) {
        await params.onUsage({
          modelId: candidateModelId,
          usage: rawUsage as Record<string, unknown>,
        });
      }
      const sanitized = sanitizeGeneratedTitle(result.text);
      if (sanitized) {
        return sanitized;
      }
    } catch (error) {
      console.warn(
        `Échec génération titre avec le modèle ${candidateModelId}:`,
        error instanceof Error ? error.message : error
      );
    } finally {
      clearTimeout(timeoutTimer);
    }
  }

  return fallbackTitle;
}
