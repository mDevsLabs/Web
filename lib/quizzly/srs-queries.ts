import "server-only";

import { and, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { quizzlyCardReview, quizzlyUserSynthese } from "@/lib/db/schema";
import {
  buildDailySrsQueue,
  buildFlashcardsFromSyntheses,
  type SrsGrade,
  scheduleSrsReview,
} from "@/lib/quizzly/srs";
import { FICHES_SYNTHESE } from "@/lib/quizzly/synthese-data";

/**
 * Requêtes serveur pour les flashcards à répétition espacée Quizzly (Lot F2).
 */

export async function getUserSrsQueue(userId: string, now = new Date()) {
  const db = await dbReady();
  const [userSyntheses, reviews] = await Promise.all([
    db
      .select()
      .from(quizzlyUserSynthese)
      .where(eq(quizzlyUserSynthese.userId, userId))
      .limit(50),
    db
      .select()
      .from(quizzlyCardReview)
      .where(eq(quizzlyCardReview.userId, userId))
      .limit(500),
  ]);

  const allCards = buildFlashcardsFromSyntheses({
    curriculumFiches: FICHES_SYNTHESE,
    userSyntheses,
  });

  const { dueCards, newCards, queue } = buildDailySrsQueue({
    allCards,
    now,
    reviews,
  });

  return {
    dueCount: dueCards.length,
    newCount: newCards.length,
    queue,
    reviewedTotal: reviews.length,
  };
}

export async function recordUserSrsReview(params: {
  cardId: string;
  grade: SrsGrade;
  now?: Date;
  userId: string;
}) {
  const now = params.now ?? new Date();
  const db = await dbReady();

  const [existing] = await db
    .select()
    .from(quizzlyCardReview)
    .where(
      and(
        eq(quizzlyCardReview.userId, params.userId),
        eq(quizzlyCardReview.cardId, params.cardId)
      )
    )
    .limit(1);

  const next = scheduleSrsReview({
    grade: params.grade,
    now,
    previous: existing ?? null,
  });

  const [saved] = await db
    .insert(quizzlyCardReview)
    .values({
      cardId: params.cardId,
      dueAt: next.dueAt,
      ease: next.ease,
      intervalDays: next.intervalDays,
      lastGrade: next.lastGrade,
      repetitions: next.repetitions,
      updatedAt: now,
      userId: params.userId,
    })
    .onConflictDoUpdate({
      set: {
        dueAt: next.dueAt,
        ease: next.ease,
        intervalDays: next.intervalDays,
        lastGrade: next.lastGrade,
        repetitions: next.repetitions,
        updatedAt: now,
      },
      target: [quizzlyCardReview.userId, quizzlyCardReview.cardId],
    })
    .returning();

  return saved;
}
