/**
 * URLs et politique de service des fichiers PRIVÉS (bibliothèque, fichiers de
 * projets, pièces jointes du support).
 *
 * POURQUOI CE MODULE
 *
 * Ces objets ne sont plus déposés avec une ACL publique : leur URL de stockage
 * n'est plus lisible anonymement. On ne l'expose donc jamais au client. Toutes
 * les lectures passent par la route proxy `/api/storage/private`, qui vérifie
 * la session ET la propriété (compte, projet, ticket) avant de streamer
 * l'objet. Ce module est volontairement pur (aucun accès base ni secret) pour
 * être importable par les actions, les routes et les tests.
 */

export const PRIVATE_STORAGE_ROUTE = "/api/storage/private";

/** Médias qui peuvent être affichés dans le navigateur sans exécution active. */
const INLINE_CONTENT_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/**
 * Types servis en pièce jointe. Tout le reste est rétrogradé en
 * `application/octet-stream` : une ligne héritée dont le `mime_type` venait du
 * client ne doit jamais décider du type servi.
 */
const ATTACHMENT_CONTENT_TYPES = new Set([
  ...INLINE_CONTENT_TYPES,
  "application/pdf",
  "text/markdown",
  "text/plain",
]);

export function buildPrivateFileDownloadUrl(fileId: string): string {
  return `${PRIVATE_STORAGE_ROUTE}?fileId=${encodeURIComponent(fileId)}`;
}

export function buildSupportAttachmentDownloadUrl(
  attachmentId: string
): string {
  return `${PRIVATE_STORAGE_ROUTE}?attachmentId=${encodeURIComponent(attachmentId)}`;
}

/**
 * Type réellement servi. Le `mime_type` enregistré fait foi tant qu'il
 * appartient à la liste blanche ; sinon on ne devine pas : octet-stream.
 */
export function resolveDownloadContentType(
  storedMimeType: string | null | undefined
): string {
  const normalized = String(storedMimeType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return ATTACHMENT_CONTENT_TYPES.has(normalized)
    ? normalized
    : "application/octet-stream";
}

/**
 * Les images raster s'affichent en ligne (aperçu) ; tout le reste est
 * téléchargé en pièce jointe. Combiné à `X-Content-Type-Options: nosniff`,
 * un HTML déguisé ne peut pas s'exécuter dans l'origine.
 */
export function resolveDownloadDisposition(
  contentType: string,
  fileName?: string | null
): string {
  const disposition = INLINE_CONTENT_TYPES.has(contentType)
    ? "inline"
    : "attachment";
  const safeName =
    String(fileName || "fichier")
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(0, 120) || "fichier";
  return `${disposition}; filename="${safeName}"`;
}
