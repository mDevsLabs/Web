import "server-only";

import { eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { deepResearchPlanEvent } from "@/lib/db/schema";
import type { DeepResearchEventType } from "./types";

/**
 * Journalisation temps réel légère des événements Deep Research dans la table
 * existante `DeepResearchPlanEvent` (zéro migration requise).
 *
 * Permet au flux SSE de diffuser la réflexion de l'IA, les requêtes lancées et
 * les URL en cours de visite / lues / en échec dès qu'elles surviennent.
 */

const MAX_EVENT_TEXT_CHARS = 2400;
const THINKING_FLUSH_MIN_CHARS = 180;
const THINKING_FLUSH_INTERVAL_MS = 650;

export async function appendResearchEvent(params: {
  angleId?: string | null;
  detail: Record<string, unknown>;
  eventType: DeepResearchEventType;
  jobId: string;
  userId: string;
}): Promise<string | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .insert(deepResearchPlanEvent)
      .values({
        angleId: params.angleId ?? null,
        detail: params.detail,
        eventType: params.eventType,
        jobId: params.jobId,
        userId: params.userId,
      })
      .returning({ id: deepResearchPlanEvent.id });
    return row?.id ?? null;
  } catch {
    return null;
  }
}

export async function updateResearchEventDetail(params: {
  detail: Record<string, unknown>;
  eventId: string;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db
      .update(deepResearchPlanEvent)
      .set({ detail: params.detail })
      .where(eq(deepResearchPlanEvent.id, params.eventId));
  } catch {
    // Non bloquant : la progression continue même si l'écriture échoue.
  }
}

/**
 * Regroupe les deltas de réflexion (`reasoning-delta`) d'une phase donnée dans
 * une seule ligne `DeepResearchPlanEvent` (`eventType: "thinking"`), avec un
 * flush borné en cadence et en taille pour rester fluide sans saturer Postgres.
 */
export function createThinkingStreamRecorder(params: {
  angleId?: string | null;
  jobId: string;
  phase: string;
  userId: string;
}) {
  let buffer = "";
  let eventId: string | null = null;
  let lastFlushAt = 0;
  let flushChain: Promise<void> = Promise.resolve();
  let stopped = false;

  const scheduleFlush = (force: boolean) => {
    if (stopped || !buffer.trim()) {
      return;
    }
    const now = Date.now();
    if (
      !force &&
      buffer.length < THINKING_FLUSH_MIN_CHARS &&
      now - lastFlushAt < THINKING_FLUSH_INTERVAL_MS
    ) {
      return;
    }
    lastFlushAt = now;
    const snapshot = buffer.slice(0, MAX_EVENT_TEXT_CHARS);
    flushChain = flushChain.then(async () => {
      const detail = { phase: params.phase, text: snapshot };
      if (eventId) {
        await updateResearchEventDetail({ detail, eventId });
      } else {
        eventId = await appendResearchEvent({
          angleId: params.angleId ?? null,
          detail,
          eventType: "thinking",
          jobId: params.jobId,
          userId: params.userId,
        });
      }
    });
  };

  return {
    async flush() {
      scheduleFlush(true);
      await flushChain;
    },
    push(delta: string) {
      if (!delta || stopped) {
        return;
      }
      if (buffer.length >= MAX_EVENT_TEXT_CHARS) {
        stopped = true;
        return;
      }
      buffer += delta;
      scheduleFlush(false);
    },
  };
}
