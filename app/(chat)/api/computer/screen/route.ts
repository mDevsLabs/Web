import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { assertComputerAccess } from "@/lib/may/computer/broker";
import { readLiveScreenSnapshot } from "@/lib/may/computer/live-control";

/**
 * GET /api/computer/screen
 * Retourne la dernière capture JPEG éphémère du navigateur isolé.
 * Supporte `If-None-Match` / `ETag` (304) et ne réveille jamais la VM.
 */
export async function GET(request: Request) {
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
    const snap = await readLiveScreenSnapshot({
      ifNoneMatch: request.headers.get("if-none-match"),
      ownerScope: "agent",
      userId: session.userId,
    });
    if (snap.kind === "unavailable") {
      return new Response(null, {
        headers: { "Cache-Control": "no-store" },
        status: 204,
      });
    }
    if (snap.kind === "not_modified") {
      return new Response(null, {
        headers: {
          "Cache-Control": "no-store",
          ETag: snap.etag,
        },
        status: 304,
      });
    }
    return new Response(new Uint8Array(snap.buffer), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "image/jpeg",
        ETag: snap.etag,
        "X-Content-Type-Options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    logError("GET /api/computer/screen", error);
    return errorResponse("internal_error", {
      message: "Impossible de récupérer l'écran de la VM.",
    });
  }
}
