/**
 * ============================================================================
 * VIBE — JETON LOCAL (lib/vibe/server/api/local-auth.ts)
 * ============================================================================
 *
 * Val Town n'existe plus : plus aucun service ne délivre de JWT Vibe. Le
 * backend porté (`backend/config.ts`) continue pourtant de vérifier un jeton
 * signé avec `MAI_JWT_SECRET` — c'est même ce qui garantit qu'un appelant ne
 * peut pas se déclarer quelqu'un d'autre.
 *
 * On garde donc ce contrat, mais l'autorité change de camp : l'hôte résout
 * l'identité depuis le cookie de session mAI (`resolveVibeIdentity`, qui lit
 * `users` par email/pseudo), puis signe un jeton de courte durée portant
 * `sub = users.id`. Le routeur `/api/vibe/**` l'injecte dans l'en-tête
 * `Authorization` avant de confier la requête à l'app Hono locale.
 *
 * Le jeton n'est jamais envoyé au navigateur ni journalisé : il vit le temps
 * d'un appel serveur→serveur, dans le même processus.
 */
import "server-only";
import { resolveVibeIdentity } from "../identity";
import { signToken } from "./backend/config";

const TOKEN_TTL_SECONDS = 60;

/** Identité Vibe résolue, telle que la voit le backend porté. */
export type LocalVibeIdentity = {
  tier: string;
  token: string;
  userId: number;
};

/**
 * Signe un jeton Vibe pour l'utilisateur de la session courante.
 * `null` si la session est absente ou ne correspond à aucune ligne `users`.
 */
export async function mintLocalVibeToken(): Promise<LocalVibeIdentity | null> {
  const identity = await resolveVibeIdentity().catch(() => null);
  if (!identity) {
    return null;
  }
  const userId = Number(identity.userId);
  if (!Number.isFinite(userId) || userId <= 0) {
    return null;
  }
  const token = await signToken({
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
    sub: String(userId),
    tier: identity.tier,
    username: identity.username,
  }).catch(() => null);
  if (!token) {
    return null;
  }
  return { tier: identity.tier, token, userId };
}
