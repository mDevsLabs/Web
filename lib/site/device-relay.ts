/**
 * En-têtes sortants du relais `/api/site/v1/devices` vers le backend historique.
 *
 * Ce module existe pour que les deux handlers (liste et appareil unitaire)
 * appliquent le MÊME assainissement. L'en-tête `Authorization` n'y est jamais
 * choisi par le client : il est fourni par `resolveAuthorizationHeader()` après
 * vérification de la session.
 *
 * `X-Forwarded-For` n'est PAS transmis : le client contrôle cet en-tête, et le
 * relayer — même recalculé — laissait croire au backend que l'adresse observée
 * par le bord était celle de l'appelant. Sans en-tête, l'aval se rabat sur la
 * connexion réelle, qu'aucun client ne peut falsifier. L'IP sert uniquement au
 * rate-limit local, calculée par `getClientIp()`.
 */

export const DEVICES_BACKEND_URL = "https://mai.val.run/v1/devices";

const USER_AGENT_MAX_LENGTH = 256;

/** En-tête client borné et assaini : ni saut de ligne ni longueur arbitraire. */
export function sanitizeUserAgent(value: string | null): string {
  return (value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, USER_AGENT_MAX_LENGTH);
}

export function buildDeviceRelayHeaders(params: {
  authorization: string;
  userAgent: string | null;
}): Record<string, string> {
  return {
    Authorization: params.authorization,
    "User-Agent": sanitizeUserAgent(params.userAgent),
  };
}
