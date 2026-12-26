import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerAccess } from "@/lib/may/computer/broker";
import { readLiveScreenSnapshot } from "@/lib/may/computer/live-control";

/**
 * GET /api/may/computer/screen
 * Miroir May de `GET /api/computer/screen`.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const guard = await assertMayComputerAccess({
    email: access.context.email,
    tier: access.context.tier,
    userId: access.context.userId,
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
      ownerScope: "may",
      userId: access.context.userId,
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
    logError("GET /api/may/computer/screen", error);
    return errorResponse("internal_error", {
      message: "Impossible de récupérer l'écran de l'ordinateur de May.",
    });
  }
}
