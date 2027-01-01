import { z } from "zod";
import { REGENERATE_VARIANT_SCHEMA } from "@/lib/ai/regenerate-variant";
import { REASONING_LEVELS } from "@/lib/ai/registry/reasoning";

const ALLOWED_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;

const textPartSchema = z.object({
  text: z.string().min(1).max(8000),
  type: z.enum(["text"]),
});

const filePartSchema = z.object({
  mediaType: z
    .string()
    .min(1)
    .max(127)
    .refine(
      (value) =>
        (ALLOWED_MEDIA_TYPES as readonly string[]).includes(value) ||
        value.startsWith("image/") ||
        value.startsWith("text/") ||
        value === "application/pdf" ||
        value === "application/json",
      { message: "Type de fichier non pris en charge" }
    ),
  name: z.string().min(1).max(255),
  type: z.enum(["file"]),
  url: z.url(),
});

const partSchema = z.union([textPartSchema, filePartSchema]);

const userMessageSchema = z.object({
  id: z.uuid(),
  parts: z.array(partSchema),
  role: z.enum(["user"]),
});

const toolApprovalMessageSchema = z.object({
  id: z.string(),
  parts: z.array(z.record(z.string(), z.unknown())),
  role: z.enum(["user", "assistant"]),
});

export const agentRequestBodySchema = z.object({
  assistantId: z.string().uuid().nullable().optional(),
  // Options one-shot issues du menu « + » du composer Agent : elles ne
  // s'appliquent qu'au message envoyé, jamais aux reprises du run.
  audioEnabled: z.boolean().optional(),
  autonomy: z.enum(["careful", "standard", "high"]).optional(),
  enabledCategories: z.array(z.string().max(40)).max(12).nullable().optional(),
  forceWeb: z.boolean().optional(),
  id: z.uuid(),
  imageEnabled: z.boolean().optional(),
  isGhostMode: z.boolean().optional().default(false),
  memoryEnabled: z.boolean().optional(),
  message: userMessageSchema.optional(),
  messages: z.array(toolApprovalMessageSchema).optional(),
  mode: z.enum(["agent", "plan"]).optional().default("agent"),
  modelId: z.string().min(1).max(200),
  projectId: z.string().uuid().nullable().optional(),
  // Les sept niveaux du fournisseur, pas un triplet figé : le corps de requête
  // n'accepterait sinon que low/medium/high et l'utilisateur ne pourrait pas
  // choisir « max » sur un modèle qui le propose.
  //
  // La clé est OMITTE — et non `null` — tant que l'utilisateur n'a pas choisi :
  // c'est ce qui permet à `resolveAgentReasoning` de retomber sur
  // `AgentSettings.reasoningLevel`. `null` est refusé à dessein : une régression
  // qui renverrait `null` depuis le composer doit échouer bruyamment plutôt que
  // de retomber silencieusement sur un défaut.
  reasoningLevel: z.enum(REASONING_LEVELS).optional(),
  regenerateVariant: REGENERATE_VARIANT_SCHEMA.optional(),
  resumeFromRunId: z.uuid().optional(),
  skillId: z.string().uuid().nullable().optional(),
  skillParams: z.record(z.string().max(80), z.string().max(400)).optional(),
  tasksEnabled: z.boolean().optional(),
  toolMode: z.enum(["auto", "all", "categories"]).optional().default("auto"),
  truncateAfterMessageId: z.uuid().optional(),
  visibility: z.enum(["public", "private"]).optional().default("private"),
});

export type AgentRequestBody = z.infer<typeof agentRequestBodySchema>;
