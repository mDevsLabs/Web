/**
 * Revendications d'origine des jetons de session mAI.
 *
 * Module PUR : partagé par le signataire (`lib/auth/server-auth.ts`), le
 * vérificateur rapide (`lib/auth/session.ts`) et `lib/site/session-auth.ts`.
 * Sans lui, chaque vérificateur réinventait ses contrôles — et un jeton SSE
 * signé avec le même secret passait pour une session.
 */
export const MAI_SESSION_ISSUER = "mai";

/** Destinataires acceptés : l'hôte mAI et l'application `/site`. */
export const MAI_SESSION_AUDIENCES = ["mai-web", "apps/site"] as const;

/**
 * Type de JWT de SESSION. Les jetons d'un autre usage (SSE `sse_stream`,
 * Vibe local, déverrouillage PIN) portent un `typ` différent et sont donc
 * refusés par les vérificateurs de session.
 */
export const MAI_SESSION_TOKEN_TYPE = "JWT";

/** Claims obligatoires d'un jeton de session, au-delà de `exp`/`iat`. */
export const MAI_SESSION_REQUIRED_CLAIMS = [
  "exp",
  "iat",
  "iss",
  "aud",
  "typ",
  "jti",
  "ver",
] as const;
