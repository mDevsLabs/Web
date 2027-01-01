/**
 * Estimation haute réaliste pour la réservation atomique des quotas hebdo (BUG-02).
 *
 * Réserver une valeur symbolique (512 ou 1 024 tokens) permettait à N requêtes
 * concurrentes de franchir ensemble le plafond juste avant la fin du quota.
 * On estime ici l'entrée réelle (texte / messages) + une sortie haute bornée
 * par le modèle (`maxOutputTokens`), en s'appuyant sur `estimateTokensFromText`.
 *
 * Module pur sans dépendance serveur : réutilisable et testable directement.
 */

import { estimateTokensFromText } from "@/lib/ai/usage-accounting";

export const DEFAULT_OUTPUT_RESERVATION_CAP = 32_768;
export const MIN_CHAT_RESERVATION_TOKENS = 1024;

function extractTextLength(value: unknown, depth = 0): number {
  if (depth > 6 || value === null || value === undefined) {
    return 0;
  }
  if (typeof value === "string") {
    return value.length;
  }
  if (Array.isArray(value)) {
    let total = 0;
    for (const item of value) {
      total += extractTextLength(item, depth + 1);
    }
    return total;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    let total = 0;
    if (typeof record.text === "string") {
      total += record.text.length;
    }
    if (typeof record.content === "string") {
      total += record.content.length;
    } else if (Array.isArray(record.content)) {
      total += extractTextLength(record.content, depth + 1);
    }
    if (Array.isArray(record.parts)) {
      total += extractTextLength(record.parts, depth + 1);
    }
    return total;
  }
  return 0;
}

export function estimateInputTokensFromPayload(params: {
  message?: unknown;
  messages?: unknown;
  prompt?: string | null;
  systemPrompt?: string | null;
}): number {
  let chars = 0;
  if (typeof params.systemPrompt === "string") {
    chars += params.systemPrompt.length;
  }
  if (typeof params.prompt === "string") {
    chars += params.prompt.length;
  }
  if (params.message !== undefined) {
    chars += extractTextLength(params.message);
  }
  if (params.messages !== undefined) {
    chars += extractTextLength(params.messages);
  }
  if (chars <= 0) {
    return 0;
  }
  return Math.max(1, Math.ceil(chars / 4));
}

/**
 * Calcule une estimation haute réaliste des jetons à réserver avant l'appel IA :
 *   entrée estimée + sortie maximale (agent / requête / modèle, plafonnée).
 */
export function estimateQuotaReservationTokens(params: {
  floor?: number;
  maxOutputCap?: number;
  message?: unknown;
  messages?: unknown;
  modelMaxOutput?: number | null;
  prompt?: string | null;
  requestedMaxOutput?: number | null;
  systemPrompt?: string | null;
}): number {
  const inputEstimate = estimateInputTokensFromPayload({
    message: params.message,
    messages: params.messages,
    prompt: params.prompt,
    systemPrompt: params.systemPrompt,
  });
  const cap =
    typeof params.maxOutputCap === "number" &&
    Number.isFinite(params.maxOutputCap) &&
    params.maxOutputCap > 0
      ? Math.floor(params.maxOutputCap)
      : DEFAULT_OUTPUT_RESERVATION_CAP;

  const rawOutput =
    typeof params.requestedMaxOutput === "number" &&
    Number.isFinite(params.requestedMaxOutput) &&
    params.requestedMaxOutput > 0
      ? params.requestedMaxOutput
      : typeof params.modelMaxOutput === "number" &&
          Number.isFinite(params.modelMaxOutput) &&
          params.modelMaxOutput > 0
        ? params.modelMaxOutput
        : cap;

  const outputEstimate = Math.min(Math.floor(rawOutput), cap);
  const floor = Math.max(
    1,
    Math.floor(params.floor ?? MIN_CHAT_RESERVATION_TOKENS)
  );
  return Math.max(floor, inputEstimate + outputEstimate);
}

/**
 * Estimation de repli pour la traduction (sortie jusqu'à 2× l'entrée + marge).
 */
export function estimateTranslationReservationTokens(text: string): number {
  const input = estimateTokensFromText(text);
  return Math.max(512, input + Math.max(256, input * 2));
}
