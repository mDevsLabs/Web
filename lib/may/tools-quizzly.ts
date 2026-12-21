import "server-only";

import { tool } from "ai";
import { z } from "zod";
import type { MayGateWriteFn } from "@/lib/may/runtime-tools-core";
import {
  createQuizzlyCustomQuiz,
  getQuizzlyProfileData,
  getQuizzlyStatsData,
  listQuizzlyQuestsData,
} from "@/lib/tools/quizzly-tools";

/** Outils Quizzly du runtime May (écritures toujours soumises à approbation). */
export function buildMayQuizzlyTools(params: {
  gateWrite: MayGateWriteFn;
  userId: string;
}) {
  const { gateWrite, userId } = params;

  return {
    quizzly_create_quiz: tool({
      description:
        "Crée un quiz personnalisé dans Quizzly à partir de questions structurées. Demande toujours une approbation explicite.",
      execute: async (input) => {
        const gate = await gateWrite({
          category: "documents",
          dataSummary: `Quiz Quizzly « ${input.title} » (${input.questions.length} question(s))`,
          // Effet volontairement classé `external_send` / non-auto pour exiger une confirmation explicite.
          effect: "permission_change",
          effectDescription:
            "Création d'un quiz personnel dans votre espace Quizzly",
          paramsPayload: {
            questionsCount: input.questions.length,
            subjectLabel: input.subjectLabel,
            title: input.title,
          },
          title: `Créer le quiz Quizzly « ${input.title} »`,
          toolId: "may.quizzly.create_quiz",
        });
        if (!gate.allowed) {
          return { approvalRequired: true, message: gate.message };
        }
        return createQuizzlyCustomQuiz({
          questions: input.questions,
          subjectLabel: input.subjectLabel,
          title: input.title,
          userId,
        });
      },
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
    }),

    quizzly_profile: tool({
      description:
        "Consulte le profil Quizzly de l'utilisateur (niveau, XP, série, cœurs, gemmes, ligue, matières).",
      execute: async () => getQuizzlyProfileData({ userId }),
      inputSchema: z.object({}),
    }),

    quizzly_quests: tool({
      description:
        "Liste les quêtes Quizzly quotidiennes et hebdomadaires en cours.",
      execute: async () => listQuizzlyQuestsData(userId),
      inputSchema: z.object({}),
    }),

    quizzly_stats: tool({
      description:
        "Analyse les statistiques détaillées Quizzly (progression par matière, taux de réussite, succès, révisions SRS).",
      execute: async () => getQuizzlyStatsData({ userId }),
      inputSchema: z.object({}),
    }),
  };
}
