import { tool } from "ai";
import { z } from "zod";
import {
  createQuizzlyCustomQuiz,
  getQuizzlyProfileData,
  getQuizzlyStatsData,
  listQuizzlyQuestsData,
} from "@/lib/tools/quizzly-tools";

/**
 * Outils Quizzly natifs pour le mode Chat :
 * - Lecture : `quizzlyProfile`, `quizzlyStats`, `quizzlyQuests`
 * - Écriture (approbation explicite obligatoire via `needsApproval`) : `quizzlyCreateQuiz`.
 */

export function createQuizzlyChatTools(params: {
  avatarUrl?: string | null;
  userId: string;
  username?: string | null;
}) {
  const { avatarUrl, userId, username } = params;

  return {
    quizzlyCreateQuiz: tool({
      description:
        "Crée un quiz personnalisé dans l'espace Quizzly de l'utilisateur à partir de questions structurées. Exige toujours l'approbation explicite de l'utilisateur avant enregistrement.",
      execute: async (input) =>
        createQuizzlyCustomQuiz({
          questions: input.questions,
          subjectLabel: input.subjectLabel,
          title: input.title,
          userId,
        }),
      inputSchema: z.object({
        questions: z
          .array(
            z.object({
              correctAnswers: z.array(z.number().int().min(0)).min(1),
              explanation: z.string().min(1).max(1000),
              options: z.array(z.string().min(1).max(300)).min(2).max(6),
              prompt: z.string().min(1).max(600),
              type: z.enum(["single_choice", "multiple_choice"]).optional(),
            })
          )
          .min(1)
          .max(30),
        subjectLabel: z.string().max(80).optional(),
        title: z.string().min(1).max(160),
      }),
      needsApproval: true,
    }),

    quizzlyProfile: tool({
      description:
        "Consulte le profil Quizzly de l'utilisateur connecté : niveau, XP, série, cœurs, gemmes, ligue, matières suivies et quiz complétés aujourd'hui.",
      execute: async () =>
        getQuizzlyProfileData({ avatarUrl, userId, username }),
      inputSchema: z.object({}),
    }),

    quizzlyQuests: tool({
      description:
        "Liste les quêtes Quizzly quotidiennes et hebdomadaires de l'utilisateur avec leur progression et leurs récompenses.",
      execute: async () => listQuizzlyQuestsData(userId),
      inputSchema: z.object({}),
    }),

    quizzlyStats: tool({
      description:
        "Analyse les statistiques détaillées Quizzly de l'utilisateur (progression par matière, taux de réussite, succès débloqués, révisions SRS).",
      execute: async () => getQuizzlyStatsData({ avatarUrl, userId, username }),
      inputSchema: z.object({}),
    }),
  };
}
