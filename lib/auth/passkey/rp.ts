import "server-only";

import { resoudreOrigineRequete } from "@/lib/security/origine-confiance-pure";

/**
 * Résolution sûre de la Relying Party WebAuthn (`rpId`, `origin`, `rpName`).
 *
 * WebAuthn lie chaque clé d'accès à l'origine exacte et au nom d'hôte (`rpId`).
 * On dérive ces valeurs de l'origine effective de la requête côté serveur
 * (`X-Forwarded-Host` / `Host` + `X-Forwarded-Proto`, repli sur `request.url`)
 * — jamais d'un champ fourni dans le corps JSON — afin d'empêcher tout
 * phishing cross-origin tout en restant cohérent en local (`127.0.0.1` vs
 * `localhost`) et derrière un reverse proxy HTTPS.
 */

export type WebAuthnRpConfig = {
  origin: string;
  rpId: string;
  rpName: string;
};

export function resolveWebAuthnRp(request: Request): WebAuthnRpConfig {
  const resolvedOrigin =
    resoudreOrigineRequete(request) ?? new URL(request.url).origin;
  const url = new URL(resolvedOrigin);

  return {
    origin: url.origin,
    rpId: url.hostname.toLowerCase(),
    rpName: "mAI",
  };
}
