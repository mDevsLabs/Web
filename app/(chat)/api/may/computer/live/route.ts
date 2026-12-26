import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { assertMayComputerAccess } from "@/lib/may/computer/broker";
import { getComputerLiveState } from "@/lib/may/computer/live-control";

/**
 * GET /api/may/computer/live
 * Miroir May de `GET /api/computer/live` (même VM, même session, garde May).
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

  const url = new URL(request.url);
  const includeTerminal = url.searchParams.get("includeTerminal") === "1";

  try {
    const live = await getComputerLiveState(access.context.userId, {
      includeTerminal,
      ownerScope: "may",
    });
    return Response.json(live, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/may/computer/live", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger l'état en direct de l'ordinateur de May.",
    });
  }
}
