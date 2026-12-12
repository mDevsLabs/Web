/**
 * Résolution de la base d'API mAI Code.
 *
 * Toutes les requêtes passent exclusivement par les routes Next.js /api/code/*
 * de la plateforme mAI (aucun appel à l'ancien backend Val Town).
 */
export const DEFAULT_MAI_CODE_API_BASE = "https://mai-officiel.vercel.app/api/code"

function normalizeBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  if (!trimmed) return DEFAULT_MAI_CODE_API_BASE
  // Accepter un domaine racine mAI passé sans suffixe /api/code
  if (!trimmed.endsWith("/api/code") && !trimmed.includes("/api/")) {
    return `${trimmed}/api/code`
  }
  return trimmed
}

export function getMaiCodeApiBase(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.MAI_CODE_API_BASE || env.MAI_API_BASE || env.MAI_API_URL
  if (!explicit) return DEFAULT_MAI_CODE_API_BASE
  return normalizeBase(explicit)
}

export function getMaiCodeApiV1Base(env: Record<string, string | undefined> = process.env): string {
  return `${getMaiCodeApiBase(env)}/v1`
}
