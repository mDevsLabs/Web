import { NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { hasLocalPassword } from "@/lib/auth/oauth/repository";
import { getUserPasskeyStatus } from "@/lib/auth/passkey/store";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";

/**
 * GET /api/auth/passkeys/status
 * Retourne l'état d'activation des clés d'accès, si le compte possède un mot
 * de passe local (prérequis pour l'activation) et la liste des clés enregistrées.
 */
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  try {
    const [status, hasPassword] = await Promise.all([
      getUserPasskeyStatus(session.userId),
      hasLocalPassword(session.userId),
    ]);
    return NextResponse.json(
      {
        ...status,
        hasPassword,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/auth/passkeys/status", error);
    return NextResponse.json(
      { message: "Impossible de charger l'état des clés d'accès." },
      { headers: { "Cache-Control": "no-store" }, status: 500 }
    );
  }
}
