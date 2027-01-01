import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import {
  getAvailableVerificationMethods,
  resolveActiveVerificationChallenge,
} from "@/lib/auth/verification-challenge";

/**
 * GET /api/auth/verification/methods
 * Retourne les méthodes de vérification d'étape 2 disponibles pour la session
 * de connexion en cours (exige un cookie de challenge signé issu de l'étape 1).
 */
export async function GET() {
  const challenge = await resolveActiveVerificationChallenge();
  if (!challenge) {
    return errorResponse("invalid_credentials", {
      message:
        "Session de vérification expirée. Veuillez recommencer la connexion.",
      status: 401,
    });
  }

  try {
    const payload = await getAvailableVerificationMethods(challenge);
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/auth/verification/methods", error);
    return errorResponse("service_unavailable", {
      message:
        "Impossible de charger les méthodes de vérification disponibles.",
    });
  }
}
