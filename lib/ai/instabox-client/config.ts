import "server-only";
import OpenAI from "openai";

export const INSTABOX_DEFAULT_BASE_URL = "https://mai.tunnel.to/v1";
export const INSTABOX_DEFAULT_TIMEOUT_MS = 120_000;

export function getInstaboxBaseUrl(): string {
  return (
    process.env.MAI_API_BASE_URL?.trim().replace(/\/+$/, "") ||
    INSTABOX_DEFAULT_BASE_URL
  );
}

export function getInstaboxApiKey(): string {
  const key = process.env.MAI_API_KEY?.trim();
  if (!key) {
    throw new Error("Le service IA est momentanément indisponible.");
  }
  return key;
}

export function hasInstaboxApiKey(): boolean {
  return Boolean(process.env.MAI_API_KEY?.trim());
}

export function createInstaboxOpenAIClient(options?: {
  apiKey?: string;
  baseURL?: string;
  fetch?: typeof fetch;
  maxRetries?: number;
  timeoutMs?: number;
}): OpenAI {
  return new OpenAI({
    apiKey: options?.apiKey?.trim() || getInstaboxApiKey(),
    baseURL:
      options?.baseURL?.trim().replace(/\/+$/, "") || getInstaboxBaseUrl(),
    ...(options?.fetch ? { fetch: options.fetch } : {}),
    maxRetries: options?.maxRetries ?? 1,
    timeout: options?.timeoutMs ?? INSTABOX_DEFAULT_TIMEOUT_MS,
  });
}

// Forme minimale des contrats AI SDK v3 (`LanguageModelV3`) pour implémenter
