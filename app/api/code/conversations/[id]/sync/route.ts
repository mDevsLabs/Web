import { NextResponse } from "next/server";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { requireCodeOrWebUser } from "@/lib/code/auth-dual";
import { syncConversationEventsBatch } from "@/lib/code/conversation-sync";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Normalise un `runId` distant vers un UUID v4 valide pour Postgres :
 * accepte aussi les anciens identifiants préfixés `rem_<uuid>` envoyés par des
 * CLI non encore mis à jour afin de ne jamais rejeter silencieusement la synchro.
 */
function normalizeOptionalRunUuid(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === "") {
    return value === null ? null : undefined;
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  const stripped = trimmed.startsWith("rem_") ? trimmed.slice(4) : trimmed;
  return UUID_REGEX.test(stripped) ? stripped : null;
}

const syncSchema = z.object({
  artifacts: z
    .array(
      z.object({
        clientEventId: z.string().trim().min(1).max(128),
        commandOutput: z.string().nullable().optional(),
        diffText: z.string().nullable().optional(),
        filePath: z.string().max(1024).nullable().optional(),
        kind: z.enum([
          "step",
          "tool_call",
          "diff",
          "command_output",
          "plan_deliverable",
        ]),
        metadata: z.record(z.string(), z.unknown()).optional(),
        runId: z.preprocess(
          normalizeOptionalRunUuid,
          z.string().uuid().nullable().optional()
        ),
        title: z.string().max(240),
      })
    )
    .max(100)
    .optional(),
  deviceId: z.string().uuid().nullable().optional(),
  messages: z
    .array(
      z.object({
        createdAt: z.string().optional(),
        id: z.string().trim().min(1).max(128),
        parts: z.array(z.unknown()),
        role: z.enum(["user", "assistant", "system"]),
      })
    )
    .max(100)
    .optional(),
  planDeliverable: z
    .object({
      localPlanPath: z.string().trim().min(1).max(1024),
      markdown: z.string(),
      title: z.string().trim().min(1).max(200),
    })
    .optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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
  const { id } = await context.params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = syncSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }

    const result = await syncConversationEventsBatch({
      ...parsed.data,
      chatId: id,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse("not_found", {
        message: result.message,
        status: result.status,
      });
    }

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError("POST /api/code/conversations/[id]/sync", error);
    return errorResponse("internal_error", {
      message: "Impossible de synchroniser cette conversation.",
    });
  }
}
