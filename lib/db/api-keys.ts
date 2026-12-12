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
// Depuis la migration 0106, la colonne `api_key` ne contient plus qu'une
// empreinte SHA-256 pour les nouvelles clés : le secret n'est plus
// reconstructible, donc plus lisible. Les appels internes qui ont besoin d'une
// identité utilisent `userId` (déjà transmis aux fournisseurs) ; la clé API
// reste un identifiant d'API pour les clients externes, pas un jeton interne.
//
// La fonction est conservée pour les appelants existants, mais ne lit plus
// aucune colonne sensible.
export async function getUserApiKey(_userId: string): Promise<string | null> {
  return null;
}
