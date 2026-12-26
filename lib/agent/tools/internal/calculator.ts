import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import { safeEvaluateMath } from "@/lib/tools/shared-utils";

/** Calculatrice exacte et sûre (sans `eval`), utilisable en Agent et en Plan. */
export const calculatorTool = defineTool({
  ...requireAgentToolMetadata("calculator"),
  execute: async (input) => {
    try {
      const result = safeEvaluateMath(input.expression);
      return toolSuccess({ expression: input.expression, result });
    } catch (err) {
      return toolFailure(
        "invalid_expression",
        err instanceof Error ? err.message : "Calcul impossible."
      );
    }
  },
  schema: z.object({
    expression: z.string().min(1).max(200),
  }),
  summarize: (data) => {
    if (data && typeof data === "object" && "result" in data) {
      return `Résultat : ${String((data as { result: unknown }).result)}`;
    }
    return "Calcul effectué";
  },
});
