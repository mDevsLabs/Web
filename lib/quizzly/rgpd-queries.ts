import "server-only";

import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { dbReady, getDb } from "@/lib/db/queries";
import {
  notification,
  quizzlyAchievement,
  quizzlyAssignment,
  quizzlyAssignmentSubmission,
  quizzlyCardReview,
  quizzlyChallenge,
  quizzlyClassroom,
  quizzlyClassroomMember,
  quizzlyCoachConversation,
  quizzlyCoachMessage,
  quizzlyExamSession,
  quizzlyFollowMirror,
  quizzlyFriendship,
  quizzlyGiftTransaction,
  quizzlyLeagueSeat,
  quizzlyPrivateLeague,
  quizzlyPrivateLeagueMember,
  quizzlyProfile,
  quizzlyQuest,
  quizzlyQuizAttempt,
  quizzlyQuizProgress,
  quizzlyReport,
  quizzlyUserQuiz,
  quizzlyUserSynthese,
} from "@/lib/db/schema";
import { QUIZZLY_NOTIFICATION_TYPES } from "@/lib/notifications/types";
import { COACH_INTENTS } from "@/lib/quizzly/coach";
import { normaliserNomAffiche } from "@/lib/quizzly/name";
import { normaliserPreferencesQuizzly } from "@/lib/quizzly/preferences";
import { estAnneeScolaire, type SchoolYear } from "@/lib/quizzly/program";
import { assurerProfil } from "@/lib/quizzly/queries/profile-and-stats";
import { normaliserMatieres } from "@/lib/quizzly/subjects";
import {
  type PaireSuivi,
  retirerAbonnements,
} from "@/lib/quizzly/vibe-follows";

const importUserQuestionSchema = z
  .object({
    correctAnswers: z.array(z.number().int().min(0).max(20)).min(1).max(10),
    explanation: z.string().max(1500),
    id: z.string().min(1).max(40),
    options: z.array(z.string().max(500)).min(2).max(10),
    prompt: z.string().min(1).max(1500),
    type: z.enum(["single_choice", "multiple_choice"]),
  })
  .strict();

const importUserQuizSchema = z
  .object({
    id: z.string().min(1).max(80),
    questions: z.array(importUserQuestionSchema).max(50),
    sourceFilename: z.string().max(255).nullable().optional(),
    sourceKind: z.enum(["pdf", "docx", "text"]).default("text"),
    subjectLabel: z.string().max(80).default("Cours personnel"),
    title: z.string().min(1).max(160),
  })
  .strict();

const importUserSyntheseSchema = z
  .object({
    commonMistakes: z.array(z.string().max(500)).max(20).default([]),
    formulaOrRule: z.string().max(1500).nullable().optional(),
    keyPoints: z.array(z.string().max(500)).max(20).default([]),
    mnemonic: z.string().max(500).nullable().optional(),
    quizId: z.string().min(1).max(80),
    summary: z.string().min(1).max(3000),
    title: z.string().min(1).max(160),
  })
  .strict();

const importSrsCardSchema = z
  .object({
    cardId: z.string().min(1).max(160),
    cardMetadata: z
      .object({
        answer: z.string().max(1000),
        explanation: z.string().max(1500).optional(),
        hint: z.string().max(500).optional(),
        question: z.string().max(1500),
        quizId: z.string().max(160).optional(),
        subjectId: z.string().max(40).optional(),
        subjectLabel: z.string().max(80),
        title: z.string().max(160),
      })
      .nullable()
      .optional(),
    difficulty: z.number().min(1).max(10).default(5),
    dueAt: z.string().datetime(),
    ease: z.number().min(1.1).max(5).default(2.5),
    intervalDays: z.number().int().min(0).max(3650).default(0),
    lapses: z.number().int().min(0).max(1000).default(0),
    lastGrade: z.number().int().min(0).max(5).default(0),
    repetitions: z.number().int().min(0).max(1000).default(0),
    stability: z.number().min(0.1).max(3650).default(1),
  })
  .strict();

const importCoachConversationSchema = z
  .object({
    id: z.string().min(1).max(80),
    intent: z.enum(COACH_INTENTS).default("chat"),
    pinned: z.boolean().default(false),
    title: z.string().min(1).max(80),
  })
  .strict();

const importCoachMessageSchema = z
  .object({
    conversationId: z.string().min(1).max(80),
    role: z.enum(["assistant", "user"]),
    text: z.string().min(1).max(8000),
  })
  .strict();

export const quizzlyRgpdImportSchema = z
  .object({
    coachConversations: z
      .array(importCoachConversationSchema)
      .max(100)
      .optional(),
    coachMessages: z.array(importCoachMessageSchema).max(1000).optional(),
    profile: z
      .object({
        displayName: z.string().max(40).nullable().optional(),
        preferences: z.record(z.string(), z.unknown()).optional(),
        schoolYear: z.string().max(12).optional(),
        subjects: z.array(z.string().max(40)).max(40).optional(),
        yearChosen: z.boolean().optional(),
      })
      .optional(),
    srsCards: z.array(importSrsCardSchema).max(1000).optional(),
    userQuizzes: z.array(importUserQuizSchema).max(100).optional(),
    userSyntheses: z.array(importUserSyntheseSchema).max(100).optional(),
    version: z.literal("quizzly-2.0"),
  })
  .passthrough();

export type QuizzlyRgpdExport = {
  achievements: { achievementId: string; unlockedAt: string }[];
  attempts: {
    completedAt: string | null;
    correctCount: number;
    durationMs: number | null;
    gemsAwarded: number;
    id: string;
    mode: string;
    quizId: string;
    quizKind: string;
    startedAt: string;
    status: string;
    subjectId: string | null;
    subjectLabel: string | null;
    title: string | null;
    totalCount: number;
    xpAwarded: number;
  }[];
  challenges: {
    challengerId: string;
    challengerScore: number | null;
    completedAt: string | null;
    createdAt: string;
    id: string;
    opponentId: string;
    opponentScore: number | null;
    quizId: string;
    quizTitle: string;
    status: string;
    winnerId: string | null;
  }[];
  coachConversations: {
    createdAt: string;
    id: string;
    intent: string;
    pinned: boolean;
    title: string;
    updatedAt: string;
  }[];
  coachMessages: {
    conversationId: string;
    createdAt: string;
    id: string;
    pinned: boolean;
    role: string;
    text: string;
  }[];
  exams: {
    completedAt: string | null;
    durationSeconds: number;
    examType: string;
    gemsAwarded: number;
    id: string;
    score: number | null;
    startedAt: string;
    status: string;
    subjectIds: string[];
    title: string;
    totalCount: number;
    xpAwarded: number;
  }[];
  exportedAt: string;
  friendships: {
    addresseeId: string;
    createdAt: string;
    id: string;
    requesterId: string;
    respondedAt: string | null;
    status: string;
  }[];
  gifts: {
    createdAt: string;
    fromUserId: string;
    id: string;
    itemId: string;
    itemLabel: string;
    message: string | null;
    priceGems: number;
    toUserId: string;
  }[];
  leagueSeats: { league: string; weekKey: string; weeklyXp: number }[];
  profile: {
    cosmetics: Record<string, unknown>;
    displayName: string | null;
    gems: number;
    hearts: number;
    league: string;
    preferences: Record<string, unknown>;
    schoolYear: string;
    streakBest: number;
    streakCount: number;
    streakFreezes: number;
    streakLastDay: string | null;
    subjects: string[];
    xp: number;
    yearChosen: boolean;
  } | null;
  progress: {
    completedAt: string;
    correctCount: number;
    passed: boolean;
    quizId: string;
    totalCount: number;
  }[];
  quests: { claimedAt: string | null; progress: number; questKey: string }[];
  reports: {
    chapterTitle: string;
    createdAt: string;
    message: string;
    questionText: string;
    quizId: string;
    quizTitle: string;
    subjectLabel: string;
  }[];
  srsCards: {
    cardId: string;
    cardMetadata: unknown;
    difficulty: number;
    dueAt: string;
    ease: number;
    intervalDays: number;
    lapses: number;
    lastGrade: number;
    repetitions: number;
    stability: number;
    updatedAt: string;
  }[];
  userQuizzes: {
    bestScore: number;
    createdAt: string;
    id: string;
    questions: unknown[];
    sourceFilename: string | null;
    sourceKind: string;
    subjectLabel: string;
    title: string;
    validatedAt: string | null;
  }[];
  userSyntheses: {
    commonMistakes: string[];
    createdAt: string;
    formulaOrRule: string | null;
    id: string;
    keyPoints: string[];
    mnemonic: string | null;
    quizId: string;
    summary: string;
    title: string;
  }[];
  version: "quizzly-2.0";
};

function requireDb() {
  const db = getDb();
  if (!db) {
    throw new Error("Base de données indisponible.");
  }
  return db;
}

export async function exporterDonneesQuizzly(
  userId: string
): Promise<QuizzlyRgpdExport> {
  await dbReady();
  const db = requireDb();

  const [
    [profil],
    progressRows,
    attemptRows,
    userQuizRows,
    userSynthRows,
    srsRows,
    examRows,
    achRows,
    questRows,
    reportRows,
    seatRows,
    friendRows,
    giftRows,
    challengeRows,
    convRows,
    msgRows,
  ] = await Promise.all([
    db
      .select()
      .from(quizzlyProfile)
      .where(eq(quizzlyProfile.userId, userId))
      .limit(1),
    db
      .select()
      .from(quizzlyQuizProgress)
      .where(eq(quizzlyQuizProgress.userId, userId)),
    db
      .select()
      .from(quizzlyQuizAttempt)
      .where(eq(quizzlyQuizAttempt.userId, userId))
      .orderBy(desc(quizzlyQuizAttempt.startedAt)),
    db
      .select()
      .from(quizzlyUserQuiz)
      .where(eq(quizzlyUserQuiz.userId, userId))
      .orderBy(desc(quizzlyUserQuiz.createdAt)),
    db
      .select()
      .from(quizzlyUserSynthese)
      .where(eq(quizzlyUserSynthese.userId, userId))
      .orderBy(desc(quizzlyUserSynthese.createdAt)),
    db
      .select()
      .from(quizzlyCardReview)
      .where(eq(quizzlyCardReview.userId, userId)),
    db
      .select()
      .from(quizzlyExamSession)
      .where(eq(quizzlyExamSession.userId, userId))
      .orderBy(desc(quizzlyExamSession.startedAt)),
    db
      .select()
      .from(quizzlyAchievement)
      .where(eq(quizzlyAchievement.userId, userId)),
    db.select().from(quizzlyQuest).where(eq(quizzlyQuest.userId, userId)),
    db.select().from(quizzlyReport).where(eq(quizzlyReport.userId, userId)),
    db
      .select()
      .from(quizzlyLeagueSeat)
      .where(eq(quizzlyLeagueSeat.userId, userId)),
    db
      .select()
      .from(quizzlyFriendship)
      .where(
        or(
          eq(quizzlyFriendship.requesterId, userId),
          eq(quizzlyFriendship.addresseeId, userId)
        )
      ),
    db
      .select()
      .from(quizzlyGiftTransaction)
      .where(
        or(
          eq(quizzlyGiftTransaction.fromUserId, userId),
          eq(quizzlyGiftTransaction.toUserId, userId)
        )
      ),
    db
      .select()
      .from(quizzlyChallenge)
      .where(
        or(
          eq(quizzlyChallenge.challengerId, userId),
          eq(quizzlyChallenge.opponentId, userId)
        )
      ),
    db
      .select()
      .from(quizzlyCoachConversation)
      .where(eq(quizzlyCoachConversation.userId, userId)),
    db
      .select()
      .from(quizzlyCoachMessage)
      .where(eq(quizzlyCoachMessage.userId, userId)),
  ]);

  return {
    achievements: achRows.map((a) => ({
      achievementId: a.achievementId,
      unlockedAt: a.unlockedAt.toISOString(),
    })),
    attempts: attemptRows.map((a) => ({
      completedAt: a.completedAt ? a.completedAt.toISOString() : null,
      correctCount: a.correctCount,
      durationMs: a.durationMs,
      gemsAwarded: a.gemsAwarded,
      id: a.id,
      mode: a.mode,
      quizId: a.quizId,
      quizKind: a.quizKind,
      startedAt: a.startedAt.toISOString(),
      status: a.status,
      subjectId: a.subjectId,
      subjectLabel: a.subjectLabel,
      title: a.title,
      totalCount: a.totalCount,
      xpAwarded: a.xpAwarded,
    })),
    challenges: challengeRows.map((c) => ({
      challengerId: c.challengerId,
      challengerScore: c.challengerScore,
      completedAt: c.completedAt ? c.completedAt.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
      id: c.id,
      opponentId: c.opponentId,
      opponentScore: c.opponentScore,
      quizId: c.quizId,
      quizTitle: c.quizTitle,
      status: c.status,
      winnerId: c.winnerId,
    })),
    coachConversations: convRows.map((c) => ({
      createdAt: c.createdAt.toISOString(),
      id: c.id,
      intent: c.intent,
      pinned: c.pinned,
      title: c.title,
      updatedAt: c.updatedAt.toISOString(),
    })),
    coachMessages: msgRows.map((m) => ({
      conversationId: m.conversationId,
      createdAt: m.createdAt.toISOString(),
      id: m.id,
      pinned: m.pinned,
      role: m.role,
      text: m.text,
    })),
    exams: examRows.map((e) => ({
      completedAt: e.completedAt ? e.completedAt.toISOString() : null,
      durationSeconds: e.durationSeconds,
      examType: e.examType,
      gemsAwarded: e.gemsAwarded,
      id: e.id,
      score: e.score,
      startedAt: e.startedAt.toISOString(),
      status: e.status,
      subjectIds: e.subjectIds,
      title: e.title,
      totalCount: e.totalCount,
      xpAwarded: e.xpAwarded,
    })),
    exportedAt: new Date().toISOString(),
    friendships: friendRows.map((f) => ({
      addresseeId: f.addresseeId,
      createdAt: f.createdAt.toISOString(),
      id: f.id,
      requesterId: f.requesterId,
      respondedAt: f.respondedAt ? f.respondedAt.toISOString() : null,
      status: f.status,
    })),
    gifts: giftRows.map((g) => ({
      createdAt: g.createdAt.toISOString(),
      fromUserId: g.fromUserId,
      id: g.id,
      itemId: g.itemId,
      itemLabel: g.itemLabel,
      message: g.message,
      priceGems: g.priceGems,
      toUserId: g.toUserId,
    })),
    leagueSeats: seatRows.map((s) => ({
      league: s.league,
      weekKey: s.weekKey,
      weeklyXp: s.weeklyXp,
    })),
    profile: profil
      ? {
          cosmetics: profil.cosmetics,
          displayName: profil.displayName,
          gems: profil.gems,
          hearts: profil.hearts,
          league: profil.league,
          preferences: profil.preferences,
          schoolYear: profil.schoolYear,
          streakBest: profil.streakBest,
          streakCount: profil.streakCount,
          streakFreezes: profil.streakFreezes,
          streakLastDay: profil.streakLastDay,
          subjects: profil.subjects,
          xp: profil.xp,
          yearChosen: profil.yearChosen,
        }
      : null,
    progress: progressRows.map((p) => ({
      completedAt: p.completedAt.toISOString(),
      correctCount: p.correctCount,
      passed: p.passed,
      quizId: p.quizId,
      totalCount: p.totalCount,
    })),
    quests: questRows.map((q) => ({
      claimedAt: q.claimedAt ? q.claimedAt.toISOString() : null,
      progress: q.progress,
      questKey: q.questKey,
    })),
    reports: reportRows.map((r) => ({
      chapterTitle: r.chapterTitle,
      createdAt: r.createdAt.toISOString(),
      message: r.message,
      questionText: r.questionText,
      quizId: r.quizId,
      quizTitle: r.quizTitle,
      subjectLabel: r.subjectLabel,
    })),
    srsCards: srsRows.map((s) => ({
      cardId: s.cardId,
      cardMetadata: s.cardMetadata,
      difficulty: s.difficulty,
      dueAt: s.dueAt.toISOString(),
      ease: s.ease,
      intervalDays: s.intervalDays,
      lapses: s.lapses,
      lastGrade: s.lastGrade,
      repetitions: s.repetitions,
      stability: s.stability,
      updatedAt: s.updatedAt.toISOString(),
    })),
    userQuizzes: userQuizRows.map((u) => ({
      bestScore: u.bestScore,
      createdAt: u.createdAt.toISOString(),
      id: u.id,
      questions: u.questions,
      sourceFilename: u.sourceFilename,
      sourceKind: u.sourceKind,
      subjectLabel: u.subjectLabel,
      title: u.title,
      validatedAt: u.validatedAt ? u.validatedAt.toISOString() : null,
    })),
    userSyntheses: userSynthRows.map((s) => ({
      commonMistakes: s.commonMistakes,
      createdAt: s.createdAt.toISOString(),
      formulaOrRule: s.formulaOrRule,
      id: s.id,
      keyPoints: s.keyPoints,
      mnemonic: s.mnemonic,
      quizId: s.quizId,
      summary: s.summary,
      title: s.title,
    })),
    version: "quizzly-2.0",
  };
}

/**
 * L'import restaure les réglages pédagogiques, cours personnels, fiches,
 * cartes SRS et conversations du Coach sans jamais accorder de devise,
 * d'XP, de série ou de ligue depuis un JSON côté client.
 */
export async function importerDonneesQuizzly(
  userId: string,
  payload: unknown
): Promise<{
  restoredConversations: number;
  restoredQuizzes: number;
  restoredSrs: number;
  restoredSyntheses: number;
}> {
  const parsed = quizzlyRgpdImportSchema.parse(payload);
  await dbReady();
  const db = requireDb();

  await assurerProfil(userId);

  let restoredQuizzes = 0;
  let restoredSyntheses = 0;
  let restoredSrs = 0;
  let restoredConversations = 0;

  await db.transaction(async (tx) => {
    if (parsed.profile) {
      const updates: Partial<typeof quizzlyProfile.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (
        parsed.profile.schoolYear &&
        estAnneeScolaire(parsed.profile.schoolYear)
      ) {
        const year: SchoolYear = parsed.profile.schoolYear;
        updates.schoolYear = year;
        if (parsed.profile.subjects) {
          updates.subjects = normaliserMatieres(year, parsed.profile.subjects);
        }
      }
      if (typeof parsed.profile.yearChosen === "boolean") {
        updates.yearChosen = parsed.profile.yearChosen;
      }
      if (parsed.profile.displayName !== undefined) {
        updates.displayName = parsed.profile.displayName
          ? normaliserNomAffiche(parsed.profile.displayName)
          : null;
      }
      if (parsed.profile.preferences) {
        updates.preferences = normaliserPreferencesQuizzly(
          parsed.profile.preferences
        );
      }
      await tx
        .update(quizzlyProfile)
        .set(updates)
        .where(eq(quizzlyProfile.userId, userId));
    }

    const quizIdMap = new Map<string, string>();
    for (const uq of parsed.userQuizzes ?? []) {
      const [inserted] = await tx
        .insert(quizzlyUserQuiz)
        .values({
          questions: uq.questions,
          sourceFilename: uq.sourceFilename ?? null,
          sourceKind: uq.sourceKind,
          subjectLabel: uq.subjectLabel,
          title: uq.title,
          userId,
        })
        .returning({ id: quizzlyUserQuiz.id });
      if (inserted) {
        quizIdMap.set(uq.id, inserted.id);
        restoredQuizzes += 1;
      }
    }

    const syntheseValues = (parsed.userSyntheses ?? []).flatMap((syn) => {
      const targetQuizId = quizIdMap.get(syn.quizId);
      if (!targetQuizId) {
        return [];
      }
      return [
        {
          commonMistakes: syn.commonMistakes,
          formulaOrRule: syn.formulaOrRule ?? null,
          keyPoints: syn.keyPoints,
          mnemonic: syn.mnemonic ?? null,
          quizId: targetQuizId,
          summary: syn.summary,
          title: syn.title,
          userId,
        },
      ];
    });
    if (syntheseValues.length > 0) {
      await tx.insert(quizzlyUserSynthese).values(syntheseValues);
      restoredSyntheses += syntheseValues.length;
    }

    for (const card of parsed.srsCards ?? []) {
      const inserted = await tx
        .insert(quizzlyCardReview)
        .values({
          cardId: card.cardId,
          cardMetadata: card.cardMetadata ?? null,
          difficulty: card.difficulty,
          dueAt: new Date(card.dueAt),
          ease: card.ease,
          intervalDays: card.intervalDays,
          lapses: card.lapses,
          lastGrade: card.lastGrade,
          repetitions: card.repetitions,
          stability: card.stability,
          userId,
        })
        .onConflictDoNothing()
        .returning({ cardId: quizzlyCardReview.cardId });
      if (inserted.length > 0) {
        restoredSrs += 1;
      }
    }

    const convIdMap = new Map<string, string>();
    for (const conv of parsed.coachConversations ?? []) {
      const [inserted] = await tx
        .insert(quizzlyCoachConversation)
        .values({
          intent: conv.intent,
          pinned: conv.pinned,
          title: conv.title,
          userId,
        })
        .returning({ id: quizzlyCoachConversation.id });
      if (inserted) {
        convIdMap.set(conv.id, inserted.id);
        restoredConversations += 1;
      }
    }

    const messageValues = (parsed.coachMessages ?? []).flatMap((msg) => {
      const targetConvId = convIdMap.get(msg.conversationId);
      if (!targetConvId) {
        return [];
      }
      return [
        {
          conversationId: targetConvId,
          role: msg.role,
          text: msg.text,
          userId,
        },
      ];
    });
    if (messageValues.length > 0) {
      await tx.insert(quizzlyCoachMessage).values(messageValues);
    }
  });

  return {
    restoredConversations,
    restoredQuizzes,
    restoredSrs,
    restoredSyntheses,
  };
}

/**
 * Suppression RGPD atomique de toutes les données Quizzly du compte
 * (profil, tentatives, cours, SRS, succès, quêtes, ligues, social, classes,
 * coach IA et notifications Quizzly), sans toucher au compte utilisateur mAI global.
 */
export async function supprimerDonneesQuizzly(userId: string): Promise<void> {
  await dbReady();
  const db = requireDb();

  const pairesSuivi: PaireSuivi[] = [];

  await db.transaction(async (tx) => {
    const amities = await tx
      .select({ id: quizzlyFriendship.id })
      .from(quizzlyFriendship)
      .where(
        or(
          eq(quizzlyFriendship.requesterId, userId),
          eq(quizzlyFriendship.addresseeId, userId)
        )
      );

    if (amities.length > 0) {
      const mirrors = await tx
        .select({
          followerVibeId: quizzlyFollowMirror.followerVibeId,
          followingVibeId: quizzlyFollowMirror.followingVibeId,
        })
        .from(quizzlyFollowMirror)
        .where(
          inArray(
            quizzlyFollowMirror.friendshipId,
            amities.map((a) => a.id)
          )
        );
      pairesSuivi.push(...mirrors);
    }

    await tx
      .delete(quizzlyCoachMessage)
      .where(eq(quizzlyCoachMessage.userId, userId));
    await tx
      .delete(quizzlyCoachConversation)
      .where(eq(quizzlyCoachConversation.userId, userId));

    await tx
      .delete(quizzlyAssignmentSubmission)
      .where(eq(quizzlyAssignmentSubmission.userId, userId));
    await tx
      .delete(quizzlyAssignment)
      .where(eq(quizzlyAssignment.teacherId, userId));
    await tx
      .delete(quizzlyClassroomMember)
      .where(eq(quizzlyClassroomMember.userId, userId));
    await tx
      .delete(quizzlyClassroom)
      .where(eq(quizzlyClassroom.teacherId, userId));

    await tx
      .delete(quizzlyPrivateLeagueMember)
      .where(eq(quizzlyPrivateLeagueMember.userId, userId));
    await tx
      .delete(quizzlyPrivateLeague)
      .where(eq(quizzlyPrivateLeague.ownerId, userId));

    await tx
      .delete(quizzlyChallenge)
      .where(
        or(
          eq(quizzlyChallenge.challengerId, userId),
          eq(quizzlyChallenge.opponentId, userId)
        )
      );
    await tx
      .delete(quizzlyGiftTransaction)
      .where(
        or(
          eq(quizzlyGiftTransaction.fromUserId, userId),
          eq(quizzlyGiftTransaction.toUserId, userId)
        )
      );
    await tx
      .delete(quizzlyFriendship)
      .where(
        or(
          eq(quizzlyFriendship.requesterId, userId),
          eq(quizzlyFriendship.addresseeId, userId)
        )
      );

    await tx
      .delete(quizzlyLeagueSeat)
      .where(eq(quizzlyLeagueSeat.userId, userId));
    await tx.delete(quizzlyReport).where(eq(quizzlyReport.userId, userId));
    await tx.delete(quizzlyQuest).where(eq(quizzlyQuest.userId, userId));
    await tx
      .delete(quizzlyAchievement)
      .where(eq(quizzlyAchievement.userId, userId));
    await tx
      .delete(quizzlyQuizAttempt)
      .where(eq(quizzlyQuizAttempt.userId, userId));
    await tx
      .delete(quizzlyExamSession)
      .where(eq(quizzlyExamSession.userId, userId));
    await tx
      .delete(quizzlyCardReview)
      .where(eq(quizzlyCardReview.userId, userId));
    await tx
      .delete(quizzlyUserSynthese)
      .where(eq(quizzlyUserSynthese.userId, userId));
    await tx.delete(quizzlyUserQuiz).where(eq(quizzlyUserQuiz.userId, userId));
    await tx
      .delete(quizzlyQuizProgress)
      .where(eq(quizzlyQuizProgress.userId, userId));
    await tx.delete(quizzlyProfile).where(eq(quizzlyProfile.userId, userId));

    await tx
      .delete(notification)
      .where(
        and(
          eq(notification.userId, userId),
          inArray(notification.type, [...QUIZZLY_NOTIFICATION_TYPES])
        )
      );
  });

  if (pairesSuivi.length > 0) {
    await retirerAbonnements(pairesSuivi).catch(() => {});
  }
}
