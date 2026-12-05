/**
 * Cadences de relève (polling) de Wakies, centralisées.
 *
 * Chaque relève est une invocation serverless ET une requête Neon : à 20 s, un
 * onglet ouvert gardait le compute éveillé en continu. La relève doit rester
 * plus espacée que l'auto-suspend de Neon (5 min) pour laisser le compute
 * s'endormir entre deux passages. SWR met le polling en pause quand l'onglet
 * est masqué (sauf `refreshWhenHidden`).
 */

/**
 * Relève des données visibles (historique, amis, espace de travail…).
 *
 * Quinze minutes, pas deux : à 2 min (ou 6 min) la fenêtre d'inactivité entre
 * deux relèves était trop courte pour que Neon s'endorme (seuil 5 min), donc le
 * compute restait éveillé en continu. À 15 min, il reste ~10 min de sommeil par
 * cycle. `revalidateOnFocus` est coupé globalement (voir `SWRProvider`) : la
 * fraîcheur perçue vient de la relève lente et des mutations explicites.
 */
export const WAKIES_POLL_MS = 900_000;

/**
 * Intervalle lorsque l'onglet est masqué : 0 coupe la relève SWR tant que
 * l'onglet est caché afin de laisser Neon s'endormir.
 */
export const WAKIES_POLL_HIDDEN_MS = 0;

/** `refreshInterval` SWR : rapide si l'onglet est visible, lent sinon. */
export function wakiesAlertPollInterval(): number {
  if (
    typeof document !== "undefined" &&
    document.visibilityState !== "visible"
  ) {
    return WAKIES_POLL_HIDDEN_MS;
  }
  return WAKIES_POLL_MS;
}
