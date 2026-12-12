import { type NextRequest, NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-origin";
import { clearSessionCookie, setSessionCookie } from "@/lib/session-cookie";
import { verifyMaiSessionToken } from "@/lib/session-auth";

/**
 * POST   /api/auth/session — mémorise le jeton dans un cookie httpOnly.
 * DELETE /api/auth/session — supprime le cookie (déconnexion).
 *
 * Le jeton n'est JAMAIS renvoyé au navigateur : il arrive une seule fois ici
 * (réponse d'un login/OTP), est vérifié côté serveur, puis posé en cookie
 * `HttpOnly` — plus de `localStorage`, plus de cookie lisible par JavaScript.
 */

export const runtime = "nodejs";

function noStore(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    headers: { "Cache-Control": "private, no-store" },
    status,
  });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return noStore(
      { error: { message: "Origine de la requête refusée." } },
      403
    );
  }

  const body = (await request.json().catch(() => null)) as {
    token?: unknown;
  } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token) {
    return noStore(
      { error: { message: "Jeton de session manquant." } },
      400
    );
  }

  // La signature est vérifiée AVANT d'écrire le cookie : un jeton arbitraire
  // fourni par le client ne devient jamais une session.
  const identity = await verifyMaiSessionToken(token);
  if (!identity) {
    return noStore(
      { error: { message: "Jeton de session invalide ou expiré." } },
      401
    );
  }

  await setSessionCookie(token);
  return noStore({ success: true });
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return noStore(
      { error: { message: "Origine de la requête refusée." } },
      403
    );
  }
  await clearSessionCookie();
  return noStore({ success: true });
}
