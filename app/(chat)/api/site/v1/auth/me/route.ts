import { NextResponse } from "next/server";
import { getMaiSessionToken, getMaiUser } from "@/lib/auth/session";

/**
 * Retourne l'utilisateur courant pour l'hydratation client de `/site` sans
 * forcer `await connection()` dans `app/(chat)/site/layout.tsx` (permet la
 * mise en cache CDN des pages publiques de `/site`).
 *
 * Renvoie toujours HTTP 200 `{ authenticated: false, user: null }` lorsqu'aucun
 * cookie de session n'est présent : aucun appel Neon, aucune erreur 401 console.
 */
export async function GET(): Promise<Response> {
  const token = await getMaiSessionToken();
  if (!token) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }
  const user = await getMaiUser(token);
  if (!user) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  }
  return NextResponse.json(
    {
      authenticated: true,
      user: {
        avatarUrl: user.avatarUrl ?? undefined,
        email: user.email,
        id: user.id,
        phone: user.phone,
        tier: user.tier,
        username: user.username,
      },
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
