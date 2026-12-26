import { eq } from "drizzle-orm";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { dbReady } from "@/lib/db/queries/connection";
import { maySettings } from "@/lib/db/schema";
import { requireMayAccess } from "@/lib/may/access";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  MAY_EMOJI_LEVELS,
  MAY_PROACTIVITY_LEVELS,
  MAY_REACTIONS_MODES,
  MAY_RESPONSE_LENGTHS,
  MAY_TONES,
} from "@/lib/may/contracts";
import { upsertDeclaredOrManualInterest } from "@/lib/may/interests";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import {
  getOrCreateMaySettings,
  normalizeWriteCategories,
  serializeMaySettings,
} from "@/lib/may/settings";
import {
  getOrCreateMayChat,
  insertIdempotentMayMessage,
} from "@/lib/may/thread";
import { normalizeAlertTimeZone } from "@/lib/search/alerts-logic";

const onboardingSchema = z.object({
  emojiLevel: z.enum(MAY_EMOJI_LEVELS).optional(),
  interests: z.array(z.string().trim().min(1).max(120)).min(1).max(30),
  mayReactionsMode: z.enum(MAY_REACTIONS_MODES).optional(),
  proactivityLevel: z.enum(MAY_PROACTIVITY_LEVELS).optional(),
  responseLength: z.enum(MAY_RESPONSE_LENGTHS).optional(),
  timezone: z.string().max(64).optional(),
  tone: z.enum(MAY_TONES).optional(),
  writeCategories: z
    .object({
      computer: z.boolean().optional(),
      documents: z.boolean().optional(),
      mcp: z.boolean().optional(),
      memory: z.boolean().optional(),
      plugins: z.boolean().optional(),
      reminders: z.boolean().optional(),
      skills: z.boolean().optional(),
    })
    .optional(),
});

/**
 * POST /api/may/onboarding
 * Finalise l'onboarding May : crée le fil unique, enregistre les réglages et
 * les centres d'intérêt déclarés (sans import des anciennes conversations),
 * puis insère un message d'accueil court avant le premier briefing en streaming.
 */
export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false });
  if (!access.allowed) {
    return access.response;
  }

  const { tier, userId } = access.context;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data;
    const parsed = onboardingSchema.safeParse(raw);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message:
          "Choisissez au moins un centre d'intérêt pour faire connaissance avec May.",
      });
    }

    const existing = await getOrCreateMaySettings(userId);
    if (existing.onboardingCompletedAt) {
      return Response.json(
        {
          alreadyCompleted: true,
          settings: serializeMaySettings(existing),
        },
        { status: 200 }
      );
    }

    const chatRow = await getOrCreateMayChat(userId);
    const now = new Date();
    const timezone = normalizeAlertTimeZone(
      parsed.data.timezone ?? existing.timezone
    );
    const writeCategories = normalizeWriteCategories({
      ...normalizeWriteCategories(existing.writeCategories),
      ...(parsed.data.writeCategories ?? {}),
    });

    const db = await dbReady();
    const [updated] = await db
      .update(maySettings)
      .set({
        emojiLevel: parsed.data.emojiLevel ?? existing.emojiLevel,
        mayReactionsMode:
          parsed.data.mayReactionsMode ?? existing.mayReactionsMode,
        onboardingCompletedAt: now,
        proactivityLevel:
          parsed.data.proactivityLevel ?? existing.proactivityLevel,
        responseLength: parsed.data.responseLength ?? existing.responseLength,
        timezone,
        tone: parsed.data.tone ?? existing.tone,
        updatedAt: now,
        writeCategories,
      })
      .where(eq(maySettings.userId, userId))
      .returning();

    for (const label of parsed.data.interests) {
      await upsertDeclaredOrManualInterest({
        label,
        origin: "declared",
        tier,
        userId,
      });
    }

    await insertIdempotentMayMessage({
      chatId: chatRow.id,
      idempotencyKey: `may:welcome:${userId}`,
      parts: [
        {
          text: "Ravie de te rencontrer ! Je suis May, ton assistante personnelle dans ce fil unique. Je prépare tout de suite ton premier briefing sur mesure.",
          type: "text",
        },
      ],
      role: "assistant",
      userId,
    });

    await recordMayAuditEvent({
      action: "onboarding_completed",
      detail: {
        interestsCount: parsed.data.interests.length,
        timezone,
      },
      userId,
    });

    await publishMayRealtimeEvent(userId, {
      payload: { onboardingCompletedAt: now.toISOString() },
      type: "settings_updated",
    });

    return Response.json({
      chatId: chatRow.id,
      ok: true,
      settings: serializeMaySettings(updated ?? existing),
    });
  } catch (error) {
    logError("POST /api/may/onboarding", error);
    return errorResponse("internal_error", {
      message: "Impossible de finaliser la configuration de May.",
    });
  }
}
