import { NextResponse } from "next/server";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getUserTotpStatus } from "@/lib/auth/totp";

/**
 * État TOTP du compte connecté : n'expose jamais le secret ni les codes de
 * secours, uniquement l'état d'enrôlement et la disponibilité du coffre.
 */
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  const status = await getUserTotpStatus(session.userId);
  return NextResponse.json(status, {
    headers: { "Cache-Control": "no-store" },
  });
}
