/**
 * Détection légère d'une demande naturelle de recherche approfondie (DR-1).
 * Ne déclenche jamais de job coûteux en silence : propose à l'utilisateur
 * d'ouvrir le sélecteur (profondeur, sources, estimation de quota).
 */

const DEEP_RESEARCH_PATTERNS = [
  /\brecherche\s+approfondie\b/i,
  /\bdeep\s+research\b/i,
  /\brapport\s+(?:complet|detaille|source|exhaustif)\b/i,
  /\betude\s+(?:approfondie|comparative|complete)\b/i,
  /\banalyse\s+(?:complete|approfondie)\s+(?:et\s+)?(?:sourcee|comparative)\b/i,
  /\betat\s+de\s+l['’]art\b/i,
  /\bdossier\s+source\b/i,
];

export function detectDeepResearchIntent(prompt: string): boolean {
  const clean = prompt
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  if (clean.length < 18) {
    return false;
  }
  return DEEP_RESEARCH_PATTERNS.some((re) => re.test(clean));
}
