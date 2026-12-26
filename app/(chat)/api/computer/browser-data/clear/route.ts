import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { clearUserBrowserData } from "@/lib/may/computer/workspace";

/**
 * POST /api/computer/browser-data/clear
 * Supprime les données persistées du navigateur Cloud (journal de navigation,
 * fichiers téléchargés depuis le web et purge préventive /tmp/may-browser-*).
 */
export async function POST() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const tierResult = await resolveEffectiveUserTier(session.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  const guard = await assertComputerAccess({
    email: session.user.email ?? "",
    tier: tierResult.tier,
    userId: session.userId,
  });
  if (!guard.allowed && guard.code !== "vm_unavailable") {
    return errorResponse("access_denied", {
      message: guard.message,
      status: 403,
    });
  }

  try {
    const result = await clearUserBrowserData({
      userId: session.userId,
    });
    return Response.json(
      {
        deletedFiles: result.deletedFiles,
        deletedJournalEntries: result.deletedJournalEntries,
        ok: true,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/computer/browser-data/clear", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer les données du navigateur Cloud.",
    });
  }
}
