import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { isPaidTier } from "@/lib/auth/plan";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { requireCodeOrWebUser } from "@/lib/code/auth-dual";
import {
  createSyncedConversation,
  listSyncedConversations,
} from "@/lib/code/conversation-sync";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const createSchema = z.object({
  cliSessionId: z.string().trim().max(128).optional(),
  executionDeviceId: z.string().uuid().nullable().optional(),
  executionDirectory: z.string().trim().max(1024).nullable().optional(),
  executionRootId: z.string().uuid().nullable().optional(),
  executionTarget: z.enum(["cloud", "device"]).default("cloud"),
  mode: z.enum(["chat", "agent", "plan"]).default("agent"),
  parentChatId: z.string().uuid().nullable().optional(),
  title: z.string().trim().max(160).optional(),
});

export async function GET(request: Request) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  const { searchParams } = new URL(request.url);
  const modeParam = searchParams.get("mode");
  const mode =
    modeParam === "chat" || modeParam === "agent" || modeParam === "plan"
      ? modeParam
      : undefined;
  const limit = Number(searchParams.get("limit") ?? 50);
  const sinceDeletedIso = searchParams.get("sinceDeleted") ?? undefined;

  try {
    const result = await listSyncedConversations({
      limit: Number.isFinite(limit) ? limit : 50,
      mode,
      sinceDeletedIso,
      userId: auth.userId,
    });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("GET /api/code/conversations", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger vos conversations synchronisées.",
    });
  }
}

export async function POST(request: Request) {
  const auth = await requireCodeOrWebUser(request);
  if (!auth.ok) {
    return auth.response;
  }
  if (auth.surface === "web") {
    const crossOrigin = refuserMutationCrossOrigin(request);
    if (crossOrigin) {
      return crossOrigin;
    }
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = createSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    // Le forfait Free n'a droit qu'au mode Chat parmi les modes : Agent et
    // Plan exigent Plus, Pro ou Max sur Web Cloud, Desktop et CLI.
    if (parsed.data.mode === "agent" || parsed.data.mode === "plan") {
      const tierResolution = await resolveEffectiveUserTier(auth.user);
      if (!tierResolution.ok) {
        return tierResolution.response;
      }
      if (!isPaidTier(tierResolution.tier)) {
        return errorResponse("plan_required", {
          details: {
            requiredMinTier: "plus",
            upgradeUrl: MAI_UPGRADE_URL,
          },
          message:
            "Les modes Agent et Plan sont disponibles avec mAI Plus, Pro et Max. Votre forfait Free autorise uniquement le mode Chat.",
        });
      }
    }

    // Contrôle à distance depuis le Web : flag serveur + forfait payant.
    if (parsed.data.executionTarget === "device" && auth.surface === "web") {
      const gate = await requireRemoteControlAccess({
        user: auth.user,
        userId: auth.userId,
      });
      if (!gate.allowed) {
        return gate.response;
      }
    }

    const result = await createSyncedConversation({
      ...parsed.data,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse("invalid_request", {
        message: result.message,
        status: result.status,
      });
    }

    return NextResponse.json(
      { conversation: result.conversation, ok: true },
      { headers: { "Cache-Control": "no-store" }, status: 201 }
    );
  } catch (error) {
    logError("POST /api/code/conversations", error);
    return errorResponse("internal_error", {
      message: "Impossible de créer la conversation.",
    });
  }
}
