const MAX_INITIAL_TITLE_LENGTH = 72;

/**
 * Dérive un titre initial lisible à partir du premier message utilisateur
 * (utilisé côté serveur dès `saveChat` et côté client pour l'affichage
 * optimiste dans la barre latérale).
 */
export function deriveInitialChatTitle(
  rawText: string | null | undefined,
  fallback = "Nouvelle discussion"
): string {
  const cleaned = (rawText ?? "")
    .trim()
    .replace(/^#+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) {
    return fallback;
  }
  if (cleaned.length <= MAX_INITIAL_TITLE_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_INITIAL_TITLE_LENGTH - 1).trimEnd()}…`;
}
