/**
 * ============================================================================
 * VIBE — GRAINE DU FIL (lib/vibe/server/api/feed-seed.ts)
 * ============================================================================
 *
 * `/vibe` n'avait AUCUNE graine serveur : `hydration.ts` déclarait les
 * lecteurs du profil, de l'exploration, des publications… mais pas du fil.
 * Le premier écran partait donc vide, puis attendait un aller-retour réseau.
 *
 * Plutôt que de recopier une troisième fois le SQL du fil (le backend porté le
 * connaît déjà, avec son curseur et son classement), la graine emprunte le
 * MÊME handler que le navigateur : l'app Hono locale, en mémoire, avec un
 * jeton signé pour l'utilisateur de la session. Une seule implémentation, donc
 * aucun risque de divergence entre le seed et le rafraîchissement.
 */
import "server-only";
import { vibeBackend } from "./local-app";
import { mintLocalVibeToken } from "./local-auth";

export type VibeFeedSeed = {
  nextCursor: string | null;
  posts: any[];
};

const EMPTY: VibeFeedSeed = { nextCursor: null, posts: [] };

export async function readFeedSeed(
  type: "for_you" | "stream" | "trending" = "for_you",
  tag?: string
): Promise<VibeFeedSeed> {
  const identity = await mintLocalVibeToken().catch(() => null);
  if (!identity) {
    return EMPTY;
  }
  const query = new URLSearchParams({ type });
  if (tag) {
    query.set("tag", tag);
  }
  try {
    const response = await vibeBackend.fetch(
      new Request(`http://vibe.local/v1/feed?${query.toString()}`, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${identity.token}`,
        },
      })
    );
    if (!response.ok) {
      return EMPTY;
    }
    const data = (await response.json()) as {
      nextCursor?: string | null;
      posts?: any[];
    };
    return {
      nextCursor: data.nextCursor ?? null,
      posts: Array.isArray(data.posts) ? data.posts : [],
    };
  } catch {
    return EMPTY;
  }
}
