import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolSuccess } from "@/lib/agent/types";
import { computeTextStats } from "@/lib/tools/shared-utils";

/** Statistiques précises sur un texte (mots, caractères, lignes, phrases, lecture). */
export const textStatsTool = defineTool({
  ...requireAgentToolMetadata("text_stats"),
  execute: async (input) => toolSuccess(computeTextStats(input.text)),
  schema: z.object({
    text: z.string().max(100_000),
  }),
  summarize: (data) => {
    if (data && typeof data === "object" && "words" in data) {
      const d = data as { readingTimeMinutes?: number; words: number };
      return `${d.words} mot(s) · ~${d.readingTimeMinutes ?? 1} min`;
    }
    return "Statistiques calculées";
  },
});
