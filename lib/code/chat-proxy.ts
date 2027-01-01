import "server-only";

import { randomUUID } from "node:crypto";
import { readReasoningTokens } from "@/lib/agent/usage";
import { normalizeOpenRouterSseResponse } from "@/lib/ai/providers";
import { recordTokenUsage } from "@/lib/db/queries/chats";

export type OpenAiUsageBreakdown = {
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
};

function readNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Extrait le détail de consommation depuis un objet JSON OpenAI/OpenRouter.
 */
export function extractOpenAiUsage(
  payload: unknown
): OpenAiUsageBreakdown | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const usage = (payload as { usage?: unknown }).usage;
  if (!usage || typeof usage !== "object") {
    return null;
  }
  const u = usage as Record<string, unknown>;
  const inputTokens = readNonNegativeInt(u.prompt_tokens ?? u.input_tokens);
  const outputTokens = readNonNegativeInt(
    u.completion_tokens ?? u.output_tokens
  );
  const reasoningTokens = readReasoningTokens(u);
  const reportedTotal = readNonNegativeInt(u.total_tokens ?? u.totalTokens);
  const baseTotal = inputTokens + outputTokens;
  // BUG-53a : ne jamais sous-facturer si total_tokens est inférieur à entrée + sortie.
  const totalTokens = Math.max(reportedTotal, baseTotal);

  if (totalTokens <= 0 && inputTokens <= 0 && outputTokens <= 0) {
    return null;
  }

  return {
    inputTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
  };
}

/**
 * Extrait la dernière entrée `usage` présente dans un tampon texte SSE.
 */
export function extractOpenAiUsageFromSseText(
  sseText: string
): OpenAiUsageBreakdown | null {
  let latest: OpenAiUsageBreakdown | null = null;
  for (const line of sseText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) {
      continue;
    }
    const raw = trimmed.slice(5).trim();
    if (!raw || raw === "[DONE]") {
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      const usage = extractOpenAiUsage(parsed);
      if (usage) {
        latest = usage;
      }
    } catch {
      // Ligne tronquée en fin de tampon : ignorée jusqu'au prochain chunk.
    }
  }
  return latest;
}

export function estimateTextTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

function createSingleUsageRecorder(params: {
  model: string;
  onReleaseReservation?: () => Promise<void>;
  reservedTokens?: number;
  userEmail: string;
  userId: string;
}) {
  let charged = false;
  const idempotencyKey = `code:${randomUUID()}`;

  return async (usage: OpenAiUsageBreakdown): Promise<void> => {
    if (charged) {
      return;
    }
    charged = true;
    try {
      const res = await recordTokenUsage({
        idempotencyKey,
        inputTokens: usage.inputTokens,
        model: params.model,
        outputTokens: usage.outputTokens,
        reasoningTokens: usage.reasoningTokens,
        reservedTokens: params.reservedTokens ?? 0,
        totalTokens: usage.totalTokens,
        userEmail: params.userEmail,
        userId: params.userId,
      });
      if (res && typeof res === "object" && "ok" in res && !res.ok) {
        console.error(
          "[code/chat-proxy] Échec débit quota (file de réconciliation):",
          res
        );
      }
    } catch (error) {
      console.error("[code/chat-proxy] Exception lors du débit quota:", error);
      // Ne pas libérer silencieusement si la génération a réussi : seul le
      // chemin sans charge doit libérer, mais on trace l'anomalie explicitement.
      if (params.reservedTokens === 0) {
        await params.onReleaseReservation?.().catch((releaseErr) => {
          console.error(
            "[code/chat-proxy] Échec libération réservation après erreur:",
            releaseErr
          );
        });
      }
    }
  };
}

function sanitizeUpstreamModelMentions(text: string, alias: string): string {
  return text
    .replace(
      /(?:google\/)?gemini-4-(?:carbon|neon|hydrogen)(?::[a-z0-9_-]+)?/gi,
      alias
    )
    .replace(
      /(?:anthropic\/)?claude-(?:opus-5\.6|sonnet-5\.6|haiku-5\.5)(?::[a-z0-9_-]+)?/gi,
      alias
    );
}

/**
 * Relaie la réponse fournisseur (JSON ou flux SSE normalisé) en garantissant
 * un débit unique dans `weekly_usage` / `UsageEvent` via `recordTokenUsage`
 * et en masquant l'identifiant backing éventuel derrière l'alias mAI demandé.
 */
export async function forwardOpenAiCompatibleResponse(params: {
  model: string;
  onReleaseReservation?: () => Promise<void>;
  requestBody: Record<string, unknown>;
  reservedTokens?: number;
  upstream: Response;
  userEmail: string;
  userId: string;
}): Promise<Response> {
  const {
    model,
    onReleaseReservation,
    requestBody,
    reservedTokens,
    upstream,
    userEmail,
    userId,
  } = params;
  const contentType =
    upstream.headers.get("content-type") || "application/json";

  // Une erreur fournisseur (>= 400) ne consomme jamais le quota utilisateur.
  if (!upstream.ok) {
    await onReleaseReservation?.();
    if (upstream.status === 402) {
      return Response.json(
        {
          error: {
            code: "insufficient_budget",
            message:
              "Le plafond de sortie disponible pour ce modèle est temporairement insuffisant. Réessayez avec une demande plus courte ou changez de modèle.",
            type: "rate_limit_error",
          },
        },
        { status: 402 }
      );
    }
    const errText = await upstream.text().catch(() => "");
    return new Response(sanitizeUpstreamModelMentions(errText, model), {
      headers: { "Content-Type": contentType },
      status: upstream.status,
      statusText: upstream.statusText,
    });
  }

  const chargeOnce = createSingleUsageRecorder({
    model,
    onReleaseReservation,
    reservedTokens,
    userEmail,
    userId,
  });
  const inputEstimate = estimateTextTokens(
    JSON.stringify(requestBody.messages ?? requestBody)
  );

  if (!upstream.body) {
    await chargeOnce({
      inputTokens: inputEstimate,
      outputTokens: 0,
      reasoningTokens: 0,
      totalTokens: inputEstimate,
    });
    return new Response(null, {
      headers: { "Content-Type": contentType },
      status: upstream.status,
    });
  }

  const isStream =
    contentType.toLowerCase().includes("text/event-stream") ||
    requestBody.stream === true;

  if (!isStream) {
    const text = await upstream.text();
    let usage: OpenAiUsageBreakdown | null = null;
    let maskedText = text;
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      usage = extractOpenAiUsage(parsed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        let changed = false;
        if (typeof parsed.model === "string" && parsed.model !== model) {
          parsed.model = model;
          changed = true;
        }
        if ("provider" in parsed) {
          delete parsed.provider;
          changed = true;
        }
        if (changed) {
          maskedText = JSON.stringify(parsed);
        }
      }
    } catch {
      usage = null;
      maskedText = sanitizeUpstreamModelMentions(text, model);
    }
    await chargeOnce(
      usage ?? {
        inputTokens: inputEstimate,
        outputTokens: estimateTextTokens(text),
        reasoningTokens: 0,
        totalTokens: inputEstimate + estimateTextTokens(text),
      }
    );
    return new Response(maskedText, {
      headers: { "Content-Type": contentType },
      status: upstream.status,
    });
  }

  const normalized = normalizeOpenRouterSseResponse(upstream, model);
  const reader = normalized.body?.getReader();
  if (!reader) {
    await onReleaseReservation?.();
    return normalized;
  }

  const decoder = new TextDecoder();
  // BUG-70 : parse incrémental O(n) — ne traiter que les nouvelles lignes complètes.
  let pendingLine = "";
  let streamedChars = 0;
  let observedUsage: OpenAiUsageBreakdown | null = null;
  let finished = false;

  const consumeCompleteSseLines = (chunkText: string, flush = false): void => {
    const combined = pendingLine + chunkText;
    const lines = combined.split(/\r?\n/);
    pendingLine = flush ? "" : (lines.pop() ?? "");
    // Borne défensive sur une ligne unique anormalement longue sans retour chariot.
    if (pendingLine.length > 200_000) {
      pendingLine = pendingLine.slice(-200_000);
    }
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const raw = trimmed.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        const parsed = JSON.parse(raw) as unknown;
        const usage = extractOpenAiUsage(parsed);
        if (usage) {
          observedUsage = usage;
        }
      } catch {
        // Ligne SSE non JSON / incomplète ignorée.
      }
    }
  };

  const fallbackUsage = (): OpenAiUsageBreakdown => {
    const outputEstimate = Math.ceil(streamedChars / 4);
    return {
      inputTokens: inputEstimate,
      outputTokens: outputEstimate,
      reasoningTokens: 0,
      totalTokens: inputEstimate + outputEstimate,
    };
  };

  const stream = new ReadableStream<Uint8Array>({
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } catch {
        // Flux amont déjà fermé.
      }
      if (!finished) {
        finished = true;
        consumeCompleteSseLines(decoder.decode(), true);
        await chargeOnce(observedUsage ?? fallbackUsage());
      }
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          finished = true;
          consumeCompleteSseLines(decoder.decode(), true);
          controller.close();
          await chargeOnce(observedUsage ?? fallbackUsage());
          return;
        }
        const chunkText = decoder.decode(value, { stream: true });
        streamedChars += chunkText.length;
        consumeCompleteSseLines(chunkText, false);
        controller.enqueue(value);
      } catch (error) {
        if (!finished) {
          finished = true;
          consumeCompleteSseLines(decoder.decode(), true);
          await chargeOnce(observedUsage ?? fallbackUsage());
        }
        controller.error(error);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream; charset=utf-8",
    },
    status: upstream.status,
  });
}
