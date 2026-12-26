import "server-only";

import { z } from "zod";
import { fromExistingTool } from "@/lib/agent/tools/adapters/existing";
import { AGENT_TOOL_CATALOG } from "@/lib/agent/tools/catalog";
import { codeExecution } from "@/lib/ai/tools/code-execution";

const codeExecutionInputSchema = z.object({
  code: z
    .string()
    .min(1)
    .max(20_000)
    .describe(
      "Code Python ou JavaScript complet à exécuter dans le navigateur"
    ),
  language: z.enum(["python", "javascript", "js"]).optional().default("python"),
  timeoutMs: z.number().int().min(1000).max(60_000).optional(),
});

/**
 * Outil Agent Cloud d'exécution Pyodide/JS côté navigateur (Q11).
 * Le serveur valide uniquement la charge utile ; l'exécution se fait côté
 * client dans le navigateur. Strictement exclu en mode Plan.
 */
export const codeExecutionTool = fromExistingTool({
  metadata: AGENT_TOOL_CATALOG.code_execution,
  schema: codeExecutionInputSchema,
  summarize: (data) => {
    const lang =
      data && typeof data === "object" && "language" in data
        ? String((data as { language?: unknown }).language ?? "python")
        : "python";
    return `Exécution ${lang} préparée côté navigateur (Pyodide).`;
  },
  tool: codeExecution,
});
