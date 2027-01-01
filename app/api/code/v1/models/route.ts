import { NextResponse } from "next/server";
import {
  INSTABOX_FOURNISSEUR,
  isInstaboxFamilyModelId,
} from "@/lib/ai/instabox-access";
import { hasInstaboxApiKey } from "@/lib/ai/instabox-client";
import { sortModelsForDisplay } from "@/lib/ai/model-selector/order";
import type { ChatModel } from "@/lib/ai/models";
import { fetchModelsForUser } from "@/lib/ai/models.server";
import { isHiddenBackingModelId } from "@/lib/ai/openrouter-models";
import { PROMO_FOURNISSEUR } from "@/lib/ai/promo-models-shared";
import { MAI_BACKING_MODELS } from "@/lib/ai/providers";
import { deriveModelCapabilities } from "@/lib/ai/registry/capabilities";
import { filterModelsForTier } from "@/lib/ai/registry/tiers";
import { errorResponse, logError } from "@/lib/api/error-response";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";

function isRoutableCodeModel(model: ChatModel): boolean {
  if (model.fournisseur === PROMO_FOURNISSEUR || model.promo) {
    return false;
  }
  const normalized = model.id.toLowerCase().trim();
  if (MAI_BACKING_MODELS[normalized]) {
    return true;
  }
  const isInstabox =
    model.fournisseur === INSTABOX_FOURNISSEUR ||
    isInstaboxFamilyModelId(model.id);
  if (isInstabox) {
    return hasInstaboxApiKey();
  }
  return true;
}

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
    const fetched = await fetchModelsForUser({
      apiKey: null,
      userId: auth.userId,
    });
    const tierFiltered = filterModelsForTier(fetched, tierResult.tier).filter(
      (model) => !isHiddenBackingModelId(model.id) && isRoutableCodeModel(model)
    );
    const ordered = sortModelsForDisplay(tierFiltered as any[]) as ChatModel[];
    const created = Math.floor(Date.now() / 1000);

    return NextResponse.json(
      {
        data: ordered.map((model) => {
          const caps = deriveModelCapabilities(model);
          const mergedReasoning = caps.reasoning
            ? {
                ...(model.reasoning ?? {}),
                ...(caps.reasoningDefault
                  ? { default_effort: caps.reasoningDefault }
                  : {}),
                mandatory: caps.reasoningMandatory,
                supported_efforts: caps.reasoningLevels,
              }
            : null;
          return {
            architecture: model.architecture ?? {
              input_modalities: ["text"],
              modality: "text->text",
              output_modalities: ["text"],
            },
            created,
            description: model.description || "",
            id: model.id,
            isFree: Boolean(model.isFree),
            maxContext: model.maxContext ?? 128_000,
            maxOutput: model.maxOutput ?? 16_384,
            name: model.name || model.id,
            object: "model",
            owned_by: "mAI",
            provider: model.provider || "mdevslabs",
            reasoning: mergedReasoning,
            supported_parameters: model.supported_parameters ?? [
              "temperature",
              "top_p",
              "max_tokens",
              "stream",
              "stop",
              "tools",
              "tool_choice",
            ],
            toolcall: caps.tools,
            vision: caps.vision,
          };
        }),
        object: "list",
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    logError("GET /api/code/v1/models", error);
    return errorResponse("service_unavailable", {
      message: "Le catalogue des modèles mAI est temporairement indisponible.",
    });
  }
}
