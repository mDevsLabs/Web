import type { NextRequest } from "next/server";

/**
 * Contrôle d'origine des écritures.
 *
 * Le cookie de session est `SameSite=Lax`, ce qui bloque déjà l'envoi
 * cross-site sur POST ; cette vérification est la seconde barrière : une
 * requête qui porte un `Origin` étranger est refusée, même si le navigateur
 * envoyait le cookie.
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("host") ?? "";
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
