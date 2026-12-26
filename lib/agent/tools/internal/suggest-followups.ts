import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolSuccess } from "@/lib/agent/types";

/**
 * Propose 2 à 4 réponses de suivi ou questions cliquables qui s'envoient
 * automatiquement au clic (lecture seule, aucune mutation).
 */
export const suggestFollowupsTool = defineTool({
  ...requireAgentToolMetadata("suggest_followups"),
  execute: async (input) =>
    toolSuccess({
      options: input.options.slice(0, 4).map((opt, idx) => ({
        id: opt.id?.trim() || `followup-${idx + 1}`,
        kind: opt.kind ?? "followup",
        label: opt.label.trim().slice(0, 80),
        prompt: opt.prompt.trim().slice(0, 500),
      })),
      promptTitle: input.promptTitle?.trim() || null,
    }),
  schema: z.object({
    options: z
      .array(
        z.object({
          id: z.string().max(40).optional(),
          kind: z.enum(["followup", "choice"]).optional(),
          label: z.string().min(1).max(80),
          prompt: z.string().min(1).max(500),
        })
      )
      .min(1)
      .max(4),
    promptTitle: z.string().max(160).optional(),
  }),
  summarize: (data) => {
    if (data && typeof data === "object" && "options" in data) {
      const len = Array.isArray((data as { options: unknown }).options)
        ? (data as { options: unknown[] }).options.length
        : 0;
      return `${len} suggestion(s) proposée(s)`;
    }
    return "Suggestions de suivi";
  },
});
