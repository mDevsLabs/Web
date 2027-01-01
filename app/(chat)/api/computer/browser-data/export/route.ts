import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { exportUserBrowserData } from "@/lib/may/computer/workspace";

/**
 * POST /api/computer/browser-data/export
 * Exporte en JSON les données persistées du navigateur Cloud (historique 7 j
 * et métadonnées des fichiers téléchargés). Profil Chromium éphémère.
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
    const payload = await exportUserBrowserData(session.userId);
    const filename = `mai-navigateur-cloud-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Type": "application/json; charset=utf-8",
      },
      status: 200,
    });
  } catch (error) {
    logError("POST /api/computer/browser-data/export", error);
    return errorResponse("internal_error", {
      message: "Impossible d'exporter les données du navigateur Cloud.",
    });
  }
}
