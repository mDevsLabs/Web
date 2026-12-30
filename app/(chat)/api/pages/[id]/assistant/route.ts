import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { fetchUserModels } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { createReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import { createReasoningChunkWriter } from "@/lib/ai/reasoning-stream";
import { getModelCapabilitiesFor } from "@/lib/ai/registry";
import { resolveReasoningEffort } from "@/lib/ai/registry/capabilities";
import { resolveReasoningProviderOptions } from "@/lib/ai/registry/reasoning";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { getMaiSessionToken } from "@/lib/auth/session";
import {
  enforceChatRateLimit,
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { buildProjectPagesPromptBlock } from "@/lib/chat/project-pages-context";
import {
  getProjectPagesForInjection,
  replacePageMessages,
} from "@/lib/db/queries/pages";
import { getUserPreferences } from "@/lib/db/queries/users";
import { getPageAccess } from "@/lib/pages/access";
import { pageErrorResponse, requirePageSession } from "@/lib/pages/http";
import { PAGE_MESSAGE_KEEP } from "@/lib/pages/limits";
import { canUsePageAssistant } from "@/lib/pages/permissions";
import { memoryBlockForPage } from "@/lib/pages/personal";
import { normalizePageFont } from "@/lib/pages/style";
import { createPageTools } from "@/lib/pages/tools";
import { recordPageTokenUsage } from "@/lib/pages/usage";
import { buildPageSystemPrompt } from "@/lib/prompts/pages";
import { generateUUID } from "@/lib/utils";

export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

const messageSchema = z.object({
  id: z.string().min(1).max(128),
  parts: z.array(z.unknown()).max(80),
  role: z.enum(["user", "assistant", "system"]),
});

const bodySchema = z.object({
  intent: z.enum(["edit", "propose"]).optional(),
  messages: z.array(messageSchema).min(1).max(PAGE_MESSAGE_KEEP),
  modelId: z.string().max(120).optional(),
  selection: z.string().max(8000).optional(),
  // Ancrage de la sélection (offsets dans le contenu de la page) : permet de
  // cibler l'occurrence exacte choisie par l'utilisateur (issue #52).
  selectionAnchor: z
    .object({
      end: z.number().int().min(1).max(5_000_000),
      start: z.number().int().min(0).max(5_000_000),
    })
    .optional(),
});

async function resolvePagesRuntime(params: { tier: string; userId: string }) {
  const [catalogue, prefs, modelId] = await Promise.all([
    fetchUserModels({ tier: params.tier }).catch(() => []),
    getUserPreferences(params.userId).catch(() => null),
    getInternalModelId("pages_default"),
  ]);
  return { catalogue, modelId, prefs };
}

export async function POST(request: Request, { params }: Params) {
  let quotaReservation: Awaited<
    ReturnType<typeof reserveWeeklyTokenQuota>
  > | null = null;
  let quotaHandedOff = false;
  try {
    const auth = await requirePageSession();
    if ("error" in auth) {
      return auth.error;
    }
    const tierResult = await resolveEffectiveUserTier(auth.session.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    quotaReservation = await reserveWeeklyTokenQuota({
      reserveTokens: 1024,
      resetAt: auth.session.user.resetAt,
      tier: tierResult.tier,
      tokensUsedHint: auth.session.user.tokensUsed,
      userId: auth.userId,
    });
    if (quotaReservation.response) {
      return quotaReservation.response;
    }
    await enforceChatRateLimit(request, auth.userId);
    const { id } = await params;
    const access = await getPageAccess({
      pageId: id,
      userEmail: auth.email,
      userId: auth.userId,
    });
    if (!access || !canUsePageAssistant(access.role)) {
      return errorResponse("not_found", { message: "Page introuvable." });
    }
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodySchema.parse(bodyResult.data);
    const incoming = body.messages.slice(-PAGE_MESSAGE_KEEP);
    const last = incoming.at(-1);
    if (last?.role !== "user") {
      return errorResponse("invalid_request", {
        message: "Le dernier message doit venir de vous.",
      });
    }
    const { catalogue, modelId, prefs } = await resolvePagesRuntime({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    const capabilities = getModelCapabilitiesFor(
      modelId,
      catalogue.length > 0 ? catalogue : undefined
    );
    const effort = resolveReasoningEffort({
      capabilities,
      preferred: prefs?.reasoningLevel,
    });
    const providerOptions = effort.effort
      ? resolveReasoningProviderOptions(effort.effort)
      : undefined;
    const [memoryBlock, projectPages] = await Promise.all([
      memoryBlockForPage({
        projectId: access.page.projectId ?? null,
        tier: tierResult.tier,
        userId: auth.userId,
      }),
      access.page.projectId
        ? getProjectPagesForInjection({
            projectId: access.page.projectId,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);
    const projectPagesBlock = buildProjectPagesPromptBlock({
      excludePageId: access.page.id,
      pages: projectPages,
    });
    const system = buildPageSystemPrompt({
      accountEnabled: Boolean(prefs?.enabled),
      accountInstructions: prefs?.customInstructions ?? null,
      defaultFont: normalizePageFont(prefs?.pagesDefaultFont),
      intent: body.intent ?? "propose",
      memoryBlock,
      pagePrompt: access.page.customPrompt,
      projectInstructions: access.projectInstructions,
      projectPagesBlock,
      selection: body.selection ?? null,
      selectionAnchor: body.selectionAnchor ?? null,
    });
    const storedUserId = access.page.userId;
    const pageId = access.page.id;
    const projectId = access.page.projectId;
    await replacePageMessages({
      messages: incoming.map((message) => ({
        id: message.id,
        parts: message.parts,
        role: message.role,
      })),
      pageId,
      userId: storedUserId,
    });

    const usageEventKey = generateUUID();
    const sessionToken = await getMaiSessionToken();
    const uiMessages = incoming as unknown as UIMessage[];
    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        const reasoningSink = createReasoningDetailsSink();
        const reasoningWriter = createReasoningChunkWriter(
          writer,
          `reasoning-${pageId}`
        );
        reasoningSink.onDelta = (text) => reasoningWriter.push(text);
        const model = getLanguageModel(modelId, {
          reasoningSink,
          sessionToken,
          userId: auth.userId,
        });
        const result = streamText({
          abortSignal: request.signal,
          ...(providerOptions ? { providerOptions } : {}),
          messages: await convertToModelMessages(uiMessages),
          model,
          onAbort() {
            reasoningWriter.finish();
          },
          onEnd: async ({ totalUsage }) => {
            reasoningWriter.finish();
            const usage = totalUsage as {
              completionTokens?: number;
              inputTokens?: number;
              outputTokens?: number;
              promptTokens?: number;
              totalTokens?: number;
            };
            try {
              await recordPageTokenUsage({
                model: modelId,
                onReleaseReservation: quotaReservation?.release,
                onReservationSettled: quotaReservation?.markCommitted,
                projectId,
                reservedTokens: quotaReservation?.reservedTokens,
                sessionToken,
                usage,
                usageEventKey,
                userEmail: auth.email,
                userId: auth.userId,
              });
            } catch (error) {
              console.error("[pages] décompte", error);
            }
          },
          onError() {
            void quotaReservation?.release();
            reasoningWriter.finish();
          },
          stopWhen: stepCountIs(8),
          system,
          tools: createPageTools({
            pageId,
            selection: body.selection
              ? { anchor: body.selectionAnchor ?? null, text: body.selection }
              : null,
            userId: storedUserId,
            writer,
          }),
        });
        writer.merge(result.toUIMessageStream({ sendReasoning: true }));
      },
      generateId: () => generateUUID(),
      onEnd: async ({ responseMessage }) => {
        await quotaReservation?.release();
        const thread = [...incoming];
        if (responseMessage?.id && responseMessage.parts.length > 0) {
          const index = thread.findIndex(
            (message) => message.id === responseMessage.id
          );
          const next = {
            id: responseMessage.id,
            parts: responseMessage.parts,
            role: responseMessage.role as "assistant" | "system" | "user",
          };
          if (index >= 0) {
            thread[index] = next;
          } else if (
            next.role === "assistant" ||
            next.role === "user" ||
            next.role === "system"
          ) {
            thread.push(next);
          }
        }
        await replacePageMessages({
          messages: thread.flatMap((message) => {
            if (
              message.role !== "user" &&
              message.role !== "assistant" &&
              message.role !== "system"
            ) {
              return [];
            }
            return [
              {
                id: message.id,
                parts: message.parts,
                role: message.role,
              },
            ];
          }),
          pageId,
          userId: storedUserId,
        });
      },
      originalMessages: uiMessages,
    });
    quotaHandedOff = true;
    return createUIMessageStreamResponse({ stream });
  } catch (error) {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
    return pageErrorResponse(error);
  } finally {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
  }
}
