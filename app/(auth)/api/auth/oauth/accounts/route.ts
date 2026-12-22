import { NextResponse } from "next/server";
import { logError } from "@/lib/api/error-response";
import { listConfiguredAuthOAuthProviders } from "@/lib/auth/oauth/config";
import {
  hasLocalPassword,
  listUserOAuthAccounts,
} from "@/lib/auth/oauth/repository";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";

/**
 * GET /api/auth/oauth/accounts
 * Liste les comptes OAuth liés à l'utilisateur connecté, si un mot de passe
 * local est défini (`hasPassword`) et quels fournisseurs sont configurés.
 */
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }

  try {
    const [linkedAccounts, hasPassword] = await Promise.all([
      listUserOAuthAccounts(session.userId),
      hasLocalPassword(session.userId),
    ]);
    return NextResponse.json(
      {
        configuredProviders: listConfiguredAuthOAuthProviders(),
        hasPassword,
        linkedAccounts,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("GET /api/auth/oauth/accounts", error);
    return NextResponse.json(
      { message: "Impossible de charger les comptes liés." },
      { headers: { "Cache-Control": "no-store" }, status: 500 }
    );
  }
}
