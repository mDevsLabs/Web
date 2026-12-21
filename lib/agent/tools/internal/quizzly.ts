import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import {
  createQuizzlyCustomQuiz,
  getQuizzlyProfileData,
  getQuizzlyStatsData,
  listQuizzlyQuestsData,
} from "@/lib/tools/quizzly-tools";

/** Outils Quizzly pour Agent et Plan (écriture protégée par approbation explicite). */

export const quizzlyProfileAgentTool = defineTool({
  ...requireAgentToolMetadata("quizzly_profile"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(
        await getQuizzlyProfileData({
          userId: context.userId,
        })
      );
    } catch (err) {
      return toolFailure(
        "quizzly_error",
        err instanceof Error ? err.message : "Profil Quizzly indisponible."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Profil Quizzly consulté",
});

export const quizzlyStatsAgentTool = defineTool({
  ...requireAgentToolMetadata("quizzly_stats"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(
        await getQuizzlyStatsData({
          userId: context.userId,
        })
      );
    } catch (err) {
      return toolFailure(
        "quizzly_error",
        err instanceof Error
          ? err.message
          : "Statistiques Quizzly indisponibles."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Statistiques Quizzly analysées",
});

export const quizzlyQuestsAgentTool = defineTool({
  ...requireAgentToolMetadata("quizzly_quests"),
  execute: async (_input, context) => {
    try {
      return toolSuccess(await listQuizzlyQuestsData(context.userId));
    } catch (err) {
      return toolFailure(
        "quizzly_error",
        err instanceof Error ? err.message : "Quêtes Quizzly indisponibles."
      );
    }
  },
  schema: z.object({}),
  summarize: () => "Quêtes Quizzly consultées",
});

export const quizzlyCreateQuizAgentTool = defineTool({
  ...requireAgentToolMetadata("quizzly_create_quiz"),
  execute: async (input, context) => {
    try {
      return toolSuccess(
        await createQuizzlyCustomQuiz({
          questions: input.questions,
          subjectLabel: input.subjectLabel,
          title: input.title,
          userId: context.userId,
        })
      );
    } catch (err) {
      return toolFailure(
        "quizzly_create_error",
        err instanceof Error ? err.message : "Création du quiz impossible."
      );
    }
  },
  schema: z.object({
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
  summarize: (data) => {
    if (data && typeof data === "object" && "title" in data) {
      return `Quiz créé : ${String((data as { title: unknown }).title)}`;
    }
    return "Quiz Quizzly créé";
  },
});
