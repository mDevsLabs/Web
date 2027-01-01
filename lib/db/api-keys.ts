import "server-only";

// Accès historique à la clé API personnelle du compte.
//
// Ce module projétait `SELECT api_key` — le SECRET COMPLET — pour le
// transmettre aux appels sortants. Trois problèmes, corrigés ici :
//   1. un secret stocké en clair est compromis par toute lecture non autorisée
//      de la table ;
//   2. le relire à chaque génération multipliait les copies (logs, traces) ;
//   3. une clé qui fuit ne sert plus seulement à authentifier : elle expose
//      toutes les autres clés du compte via `GET /api-keys`.
//
// Depuis la migration 0106, la colonne `mprojects_api_keys.api_key` ne contient
// plus qu'une empreinte SHA-256 des clés API mAI (`mai-…`) : aucun secret n'est
// reconstructible, et aucun stockage BYOK OpenRouter (`sk-or-…`) n'est actif.
// Toutes les requêtes plateforme passent donc par `OPENROUTER_API_KEY`.
//
// La fonction est conservée pour les appelants existants, mais ne lit plus
// aucune colonne sensible et renvoie systématiquement `null`.
export async function getUserApiKey(_userId: string): Promise<string | null> {
  return null;
}
