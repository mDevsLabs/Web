/**
 * En-têtes de sécurité statiques de l'application.
 *
 * Extraits de `next.config.ts` pour être testables : un test qui lisait le
 * source par expression régulière laissait passer un en-tête supprimé ou une
 * valeur modifiée tant que la forme du fichier ne changeait pas.
 *
 * La CSP, elle, n'est PAS ici : elle est construite par requête dans
 * `lib/security/csp.ts`, avec un nonce (voir ce module).
 */

export type SecurityHeader = { key: string; value: string };

/**
 * Politique de permissions — liste explicite plutôt qu'absence.
 *
 * Une directive absente signifie « autorisé par défaut pour la même origine ».
 * Fermer ce qui n'est pas utilisé (`usb`, `serial`, `payment`, `geolocation`)
 * et n'ouvrir que ce que le produit exerce (caméra/micro pour les messages
 * vocaux et la visio, presse-papiers pour les boutons « copier », plein écran
 * et lecture pour les embeds) réduit la surface sans casser l'interface.
 */
export const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "autoplay=(self)",
  "camera=(self)",
  "clipboard-write=(self)",
  "display-capture=()",
  "encrypted-media=(self)",
  "fullscreen=(self)",
  "geolocation=()",
  "gyroscope=()",
  "magnetometer=()",
  "microphone=(self)",
  "midi=()",
  "payment=()",
  "picture-in-picture=(self)",
  "publickey-credentials-create=(self)",
  "publickey-credentials-get=(self)",
  "screen-wake-lock=(self)",
  "serial=()",
  "usb=()",
  "xr-spatial-tracking=()",
].join(", ");

export function buildSecurityHeaders({
  isProd,
}: {
  isProd: boolean;
}): SecurityHeader[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    {
      // Redondance assumée avec `frame-ancestors 'none'` pour les navigateurs
      // anciens.
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    { key: "X-DNS-Prefetch-Control", value: "on" },
    {
      // `same-origin-allow-popups` isole l'origine des fenêtres tierces tout
      // en conservant `window.opener` sur les popups OUVERTES par
      // l'application — les flux OAuth (intégrations, MCP) en dépendent.
      // `same-origin` couperait cette relation et laisserait le popup sans
      // moyen de rendre son résultat.
      key: "Cross-Origin-Opener-Policy",
      value: "same-origin-allow-popups",
    },
    {
      // Empêche un site tiers d'embarquer nos ressources (images, JSON) en
      // `no-cors`. Le site vitrine est dans la même origine.
      key: "Cross-Origin-Resource-Policy",
      value: "same-origin",
    },
    ...(isProd
      ? [
          {
            // `preload` : la purge des sous-domaines est irréversible avant
            // expiration, d'où sa présence uniquement en production, où le
            // domaine est effectivement soumis à la liste HSTS des navigateurs.
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ]
      : []),
  ];
}
