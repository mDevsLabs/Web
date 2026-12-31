import { z } from "zod";
import { REGENERATE_VARIANT_SCHEMA } from "@/lib/ai/regenerate-variant";
import { REASONING_LEVELS } from "@/lib/ai/registry/reasoning";
import { buildCustomInstructionsSchema } from "@/lib/plans/custom-instructions";
import { normalizeTierKey } from "@/lib/plans/tier-limits";

const textPartSchema = z.object({
  // Aligné sur /api/agent (8000) : le composer Chat autorise plus de 2000
  // caractères et les agents injectent parfois des prompts longs — un message
  // accepté par Agent ne doit pas être rejeté par Chat (bug 400 silencieux).
  text: z.string().min(1).max(8000),
  type: z.enum(["text"]),
});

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
] as const;

const filePartSchema = z.object({
  filename: z.string().min(1).max(255).optional(),
  mediaType: z
    .string()
    .min(1)
    .max(127)
    .refine(
      (v) =>
        (ALLOWED_MEDIA_TYPES as readonly string[]).includes(v) ||
        v.startsWith("image/") ||
        v.startsWith("text/") ||
        v === "application/pdf" ||
        v === "application/json",
      { message: "Type de fichier non pris en charge" }
    ),
  // AI SDK v7 (FileUIPart) nomme le fichier `filename` ; certains envois
  // historiques portent encore `name`. Accepter les deux évite un 400 sur un
  // simple écart de nommage.
  name: z.string().min(1).max(255).optional(),
  // Référence durable du blob privé, utilisée pour réémettre une URL signée
  // quand l'ancienne a expiré (10 minutes). Ignorée si le chemin n'appartient
  // pas au compte.
  pathname: z.string().min(1).max(1024).optional(),
  type: z.enum(["file"]),
  url: z.url(),
});

const partSchema = z.union([textPartSchema, filePartSchema]);

const userMessageSchema = z.object({
  id: z.string().min(8).max(64),
  parts: z.array(partSchema),
  // Le transport AI SDK réutilise ce champ pour les flux de continuation
  // (regeneration, approval, reprise de stream) où le dernier message peut
  // être un assistant — rejeté injustement par un enum("user") strict
  // (guard=schema « message.role: user attendu »). La sémantique réelle
  // (qui peut déclencher un tour) reste garantée côté serveur dans
  // buildChatContext, qui ne traite que les messages role=user.
  role: z.enum(["user", "assistant"]),
});

const toolApprovalMessageSchema = z.object({
  id: z.string(),
  parts: z.array(z.record(z.string(), z.unknown())),
  role: z.enum(["user", "assistant"]),
});

// Message d'une session Fantôme : les parts sont libres (texte, fichier, outil)
// car ce fil n'est jamais relu en base — il ne sert qu'à reconstruire le
// contexte du tour courant, sans rien persister.
const sessionMessageSchema = z.object({
  id: z.string().min(1).max(128),
  parts: z.array(z.unknown()),
  role: z.enum(["user", "assistant", "system"]),
});

// `customInstructions` est un override par requête, borné par le forfait de
// l'utilisateur : le schéma dépend uniquement du forfait normalisé (4 valeurs
// possibles : free, plus, pro, max). Mémoïser par forfait évite de reconstruire
// tout le graphe Zod à chaque requête POST /api/chat (économie Fluid CPU).
const postRequestBodySchemaCache = new Map<
  string,
  ReturnType<typeof createPostRequestBodySchema>
>();

const createPostRequestBodySchema = (tier?: string | null) =>
  z.object({
    agentId: z.string().uuid().nullable().optional(),
    /** Fuseau horaire IANA détecté côté client (ex : Europe/Paris). */
    clientTimezone: z.string().max(100).optional(),
    customInstructions: buildCustomInstructionsSchema(tier),
    enabledTools: z.array(z.string()).optional().default([]),
    // Historique complet de la session en mode Fantôme : envoyé par le client à
    // chaque tour, jamais persisté (voir lib/chat/context.ts).
    ghostHistory: z.array(sessionMessageSchema).max(200).optional(),
    // Tolérance alignée sur l'Agent : les ids de conversation non-UUID
    // (ex. nanoid) ne doivent plus faire rejeter tout le body.
    id: z.string().min(8).max(64),
    isGhostMode: z.boolean().optional().default(false),
    message: userMessageSchema.optional(),
    messages: z.array(toolApprovalMessageSchema).optional(),
    pendingPrompt: z
      .object({
        commandId: z.string().uuid().optional(),
        text: z.string().min(1).max(4000),
      })
      .nullable()
      .optional(),
    projectId: z.string().uuid().nullable().optional(),
    // Effort de réflexion choisi dans le sélecteur de modèle. Absent : la
    // préférence enregistrée de l'utilisateur s'applique (lib/chat/context).
    reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
    selectedAgentId: z.string().uuid().nullable().optional(),
    selectedChatMode: z.string().nullable().optional(),
    selectedChatModel: z.string(),
    selectedVisibilityType: z.enum(["public", "private"]),
    skillId: z.string().uuid().nullable().optional(),
    skillParams: z
      .record(z.string(), z.string().max(2000))
      .nullable()
      .optional(),
    tags: z.array(z.string().min(1).max(30)).max(10).optional(),
    temperatureOverride: z.number().min(0).max(2).nullable().optional(),
    // Régénération (mode truncate) : message repère dont la nouvelle réponse
    // remplace tout ce qui suit. La suppression en base est différée tant que
    // la nouvelle réponse n'est pas persistée (issue #46).
    truncateAfterMessageId: z.string().min(8).max(64).optional(),
    /** Variante de régénération : standard, plus courte ou plus longue. */
    regenerateVariant: REGENERATE_VARIANT_SCHEMA.optional(),
    /** Active les consignes d'oralité naturelle (appel vocal temps réel). */
    voiceMode: z.boolean().optional(),
    /** Libellé d'origine affiché dans le titre de la conversation vocale. */
    voiceLabel: z.string().min(1).max(40).optional(),
  });

export const buildPostRequestBodySchema = (tier?: string | null) => {
  const key = normalizeTierKey(tier);
  const cached = postRequestBodySchemaCache.get(key);
  if (cached) {
    return cached;
  }
  const built = createPostRequestBodySchema(key);
  postRequestBodySchemaCache.set(key, built);
  return built;
};

// Le type est inchangé quelle que soit la limite : seule la contrainte
// `.max()` varie selon le forfait, pas la forme du payload.
export type PostRequestBody = z.infer<
  ReturnType<typeof buildPostRequestBodySchema>
>;
