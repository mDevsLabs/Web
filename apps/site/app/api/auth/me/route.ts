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

const MAI_API_BASE =
  process.env.NEXT_PUBLIC_MAI_API_URL?.replace(/\/$/, "") ||
  "https://mai.val.run";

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

  // L'amont enrichit (email, pseudo, avatar) ; une panne de ce seul appel ne
  // doit pas invalider une session valide.
  let profile: Record<string, unknown> = {};
  try {
    const res = await fetch(`${MAI_API_BASE}/usage`, {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as unknown;
      if (data && typeof data === "object") {
        profile = data as Record<string, unknown>;
      }
    }
  } catch {
    // Métadonnées partielles : l'identité vérifiée suffit à l'affichage.
  }

  return NextResponse.json(
    { user: publicUser(identity, profile) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
