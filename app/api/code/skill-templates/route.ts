import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import {
  enforceChatRateLimit,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodeSkillsSnapshot } from "@/lib/code/skills";
import { setSkillEnabled } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { installSkillTemplate } from "@/lib/skill-templates/install";

const installTemplateSchema = z.object({
  templateId: z.string().min(1).max(64),
});

/**
 * Catalogue complet des modèles de Skills (`lib/skill-templates`) et des
 * skills personnels du compte pour mAI Code.
 */
export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const tierResult = await resolveEffectiveUserTier(auth.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  try {
    const snapshot = await buildCodeSkillsSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    logError("GET /api/code/skill-templates", error);
    return errorResponse("internal_error");
  }
}

/** Installe (et active si besoin) un modèle de Skill sur le compte mAI. */
export async function POST(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    try {
      await enforceChatRateLimit(request, auth.userId);
    } catch (rateError) {
      if (
        !(rateError instanceof ChatbotError && rateError.type === "offline")
      ) {
        throw rateError;
      }
      // L'indisponibilité de Redis ne doit pas bloquer l'installation d'un modèle
      // de skill (notamment en environnement local ou incident de limitation).
      console.warn("[POST /api/code/skill-templates] Limitation ignorée :", {
        message: rateError.message,
      });
    }
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = installTemplateSchema.parse(json);

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const result = await installSkillTemplate({
      templateId: parsed.templateId,
      tier: tierResult.tier,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse(result.code, { message: result.message });
    }

    if (result.alreadyInstalled && result.skill.isEnabled === false) {
      await setSkillEnabled({
        id: result.skill.id,
        isEnabled: true,
        userId: auth.userId,
      });
    }

    const snapshot = await buildCodeSkillsSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(
      {
        alreadyInstalled: result.alreadyInstalled,
        installedSkillId: result.skill.id,
        message: result.message,
        template:
          snapshot.templates.find((item) => item.id === result.template.id) ??
          null,
        ...snapshot,
      },
      { headers: { "Cache-Control": "no-store" }, status: 200 }
    );
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError("POST /api/code/skill-templates", error);
    return errorResponse("internal_error");
  }
}
