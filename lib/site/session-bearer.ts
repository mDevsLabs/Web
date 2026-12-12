import { getMaiSessionToken } from "@/lib/auth/session";

/**
 * Résolution du `Authorization` sortant d'un relais de route.
 *
 * Une seule source est admise : le cookie httpOnly `mai_session_token`, lu et
 * vérifié côté serveur. Un `Authorization` fourni par le client n'est JAMAIS
 * relayé — le relais devenait alors un mandataire ouvert (n'importe quel
 * porteur faisait passer son propre jeton pour la session du Site, et le
 * backend aval l'acceptait sans savoir qui l'avait émis).
 *
 * L'appelant doit avoir établi la session (`requireUser()`) avant d'appeler
 * cette fonction : son résultat n'est qu'un transport, pas une autorisation.
 */
export async function resolveAuthorizationHeader(): Promise<string> {
  const token = await getMaiSessionToken();
  return token ? `Bearer ${token}` : "";
}
