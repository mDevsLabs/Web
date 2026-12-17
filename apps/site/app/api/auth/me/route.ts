import { NextResponse } from "next/server";
import { readSessionCookie } from "@/lib/session-cookie";
import { verifyMaiSessionToken } from "@/lib/session-auth";

/**
 * GET /api/auth/me — métadonnées de la session courante.
 *
 * Le renderer n'a plus le jeton : il lit ici le nom d'utilisateur, le forfait
 * et l'avatar, jamais le bearer. La réponse ne contient donc aucun champ
 * capable d'authentifier un appel.
 */

export const runtime = "nodejs";

/** Champs strictement autorisés dans la réponse. */
function publicUser(
  identity: { tier: string; userId: string },
  profile: Record<string, unknown>
) {
  return {
    avatarUrl:
      typeof profile.avatarUrl === "string" ? profile.avatarUrl : undefined,
    email: typeof profile.email === "string" ? profile.email : undefined,
    id: identity.userId,
    tier: typeof profile.tier === "string" && profile.tier.trim()
      ? profile.tier
      : identity.tier,
    username:
      typeof profile.username === "string" ? profile.username : undefined,
  };
}

export async function GET() {
  const token = await readSessionCookie();
  const identity = await verifyMaiSessionToken(token);
  if (!token || !identity) {
    return NextResponse.json(
      { user: null },
      { headers: { "Cache-Control": "private, no-store" }, status: 401 }
    );
  }

  return NextResponse.json(
    { user: publicUser(identity, {}) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
