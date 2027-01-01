import "server-only";

import { dbReady, getDb } from "@/lib/db/queries";
import { type QuizzlyUserQuestion, quizzlyUserQuiz } from "@/lib/db/schema";
import {
  chargerStatistiquesQuizzly,
  resumeQuizzly,
} from "@/lib/quizzly/queries/profile-and-stats";
import { listerQuetes } from "@/lib/quizzly/queries/quests-shop-reports";
import { generateUUID } from "@/lib/utils";

/**
 * Fonctions partagées d'accès à Quizzly (profil, statistiques, quêtes et
 * création de quiz personnalisés), utilisées par Chat, Agent/Plan et May.
 */

export async function getQuizzlyProfileData(params: {
  avatarUrl?: string | null;
  userId: string;
  username?: string | null;
}) {
  const resume = await resumeQuizzly(params.userId, {
    avatarUrl: params.avatarUrl ?? null,
    username: params.username ?? "Apprenant",
  });

  return {
    displayName: resume.displayName,
    gems: resume.gems,
    hearts: resume.hearts,
    league: resume.league,
    niveau: resume.niveau,
    pendingFriends: resume.pendingFriends,
    schoolYear: resume.schoolYear,
    streakBest: resume.streakBest,
    streakCount: resume.streakCount,
    streakFreezes: resume.streakFreezes,
    subjects: resume.subjects,
    todayQuizCount: resume.todayQuizCount,
    weeklyXp: resume.weeklyXp,
    xp: resume.xp,
    xpDansPalier: resume.xpDansPalier,
    xpPalier: resume.xpPalier,
  };
}

export async function getQuizzlyStatsData(params: {
  avatarUrl?: string | null;
  userId: string;
  username?: string | null;
}) {
  const resume = await resumeQuizzly(params.userId, {
    avatarUrl: params.avatarUrl ?? null,
    username: params.username ?? "Apprenant",
  });
  const data = await chargerStatistiquesQuizzly(params.userId, resume);

  return {
    niveau: resume.niveau,
    schoolYear: resume.schoolYear,
    statistiques: data.statistiques,
    streakCount: resume.streakCount,
    succesDebloques: data.succes.filter((s) => s.debloque).length,
    succesListe: data.succes.slice(0, 20),
    succesTotal: data.succes.length,
    xp: resume.xp,
  };
}

export async function listQuizzlyQuestsData(userId: string) {
  const quests = await listerQuetes(userId);
  return {
    count: quests.length,
    quests: quests.map((q) => ({
      claimed: q.claimed,
      description: q.description,
      key: q.key,
      label: q.label,
      monnaie: q.monnaie,
      progress: q.progress,
      reward: q.reward,
      scope: q.scope,
      target: q.target,
    })),
  };
}

export type CreateQuizzlyQuizInput = {
  questions: Array<{
    correctAnswers: number[];
    explanation: string;
    options: string[];
    prompt: string;
    type?: "single_choice" | "multiple_choice";
  }>;
  subjectLabel?: string;
  title: string;
  userId: string;
};

export async function createQuizzlyCustomQuiz(input: CreateQuizzlyQuizInput) {
  await dbReady();
  const db = getDb();
  const id = generateUUID();
  const title = input.title.trim().slice(0, 160);
  const subjectLabel = (input.subjectLabel?.trim() || "Cours personnel").slice(
    0,
    80
  );

  const normalizedQuestions: QuizzlyUserQuestion[] = input.questions
    .slice(0, 30)
    .map((q, index) => {
      const options = q.options
        .map((opt) => opt.trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 6);
      const validAnswers = q.correctAnswers.filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < options.length
      );
      return {
        correctAnswers: validAnswers.length > 0 ? validAnswers : [0],
        explanation: q.explanation.trim().slice(0, 1000),
        id: `q-${index + 1}`,
        options,
        prompt: q.prompt.trim().slice(0, 600),
        type: (q.type === "multiple_choice" || validAnswers.length > 1
          ? "multiple_choice"
          : "single_choice") as QuizzlyUserQuestion["type"],
      };
    })
    .filter((q) => q.prompt.length > 0 && q.options.length >= 2);

  if (normalizedQuestions.length === 0) {
    throw new Error("Au moins une question valide avec 2 choix est requise.");
  }

  const now = new Date();
  await db.insert(quizzlyUserQuiz).values({
    bestScore: 0,
    createdAt: now,
    id,
    questions: normalizedQuestions,
    sourceKind: "text",
    subjectLabel,
    title,
    updatedAt: now,
    userId: input.userId,
  });

  return {
    href: "/quizzly",
    id,
    ok: true,
    questionsCount: normalizedQuestions.length,
    subjectLabel,
    title,
  };
}
