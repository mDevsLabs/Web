import { z } from "zod";
import { valeurParametreAcceptable } from "@/lib/ai/skill-params";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getMaiUser } from "@/lib/auth/session";
import {
  deleteSkill,
  getSkillById,
  regenerateSkillShareId,
  togglePinSkill,
  updateSkill,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

/** Même garde que POST /api/skills — une mise à jour n'affaiblit pas la borne. */
const valeurParametreSure = z
  .string()
  .refine((valeur) => valeurParametreAcceptable(valeur) === null, {
    message:
      "valeur de paramètre refusée : elle usurpe un marqueur du prompt système ou dépasse la borne de taille",
  });

const updateSkillSchema = z.object({
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  description: z.string().max(1000).optional(),
  icon: z.string().max(50).optional(),
  instructions: z.string().min(1).max(20_000).optional(),
  isEnabled: z.boolean().optional(),
  mcpServerIds: z.array(z.string().uuid()).max(20).optional(),
  mcpToolFilter: z
    .record(z.string(), z.array(z.string()).nullable())
    .optional(),
  name: z.string().min(1).max(100).optional(),
  parameters: z
    .array(
      z.object({
        defaultValue: valeurParametreSure.optional(),
        description: z.string().max(500).optional(),
        enumValues: z.array(valeurParametreSure).optional(),
        name: z.string().min(1).max(50),
        required: z.boolean().optional(),
        type: z
          .enum(["string", "number", "integer", "boolean", "enum"])
          .optional(),
      })
    )
    .optional(),
  pinned: z.boolean().optional(),
  tags: z.array(z.string().max(50)).optional(),
  tools: z.array(z.string()).optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getMaiUser();
  if (!user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const userId = user.id || user.email;
  const { id } = await params;

  const found = await getSkillById({ id, userId });
  if (!found) {
    return errorResponse("not_found", { message: "Skill introuvable." });
  }

  return Response.json(found);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId } = session;
  const { id } = await params;

  try {
    const bodyResult = await readBoundedJsonBody<Record<string, any>>(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;

    // Cas spécial: bascule rapide d'épinglage
    if (json.togglePin) {
      const updated = await togglePinSkill({ id, userId });
      return Response.json(updated);
    }

    // Rotation du lien public : l'ancien jeton cesse immédiatement de servir,
    // sans avoir à repasser le Skill en privé. `shareId` n'est jamais accepté
    // depuis le corps de la requête — seul le serveur le génère.
    if (json.regenerateShareId) {
      const updated = await regenerateSkillShareId({ id, userId });
      if (!updated) {
        return errorResponse("not_found", { message: "Skill introuvable." });
      }
      return Response.json(updated);
    }

    const parsed = updateSkillSchema.parse(json);
    const updated = await updateSkill({
      data: parsed,
      id,
      userId,
    });

    if (!updated) {
      return errorResponse("not_found", { message: "Skill introuvable." });
    }

    return Response.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      const issues = err.issues
        .map((e) => `${e.path.join(".") || "champ"}: ${e.message}`)
        .join(" • ");
      return errorResponse("invalid_request", {
        message: `Données invalides : ${issues}`,
      });
    }
    logError("Erreur mise à jour skill", err);
    return errorResponse("internal_error", {
      message: "Erreur lors de la mise à jour du skill.",
    });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId } = session;
  const { id } = await params;

  const deleted = await deleteSkill({ id, userId });
  if (!deleted) {
    return errorResponse("not_found", { message: "Skill introuvable." });
  }

  return Response.json({
    message: "Skill supprimé avec succès",
    success: true,
  });
}
