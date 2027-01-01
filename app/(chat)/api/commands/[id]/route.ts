import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { planGuardResponse, requirePaidPlan } from "@/lib/auth/plan-guard";
import { isReservedSlashCommandTrigger } from "@/lib/chat/slash-command-catalog";
import { commandPayloadSchema } from "@/lib/commands/types";
import { deleteCustomCommand, updateCustomCommand } from "@/lib/db/queries";

const updateCommandSchema = z.object({
  actionType: z
    .enum(["mcp", "agent", "skill", "prompt", "tools", "navigation"])
    .optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  description: z.string().max(500).optional(),
  enabled: z.boolean().optional(),
  icon: z.string().max(50).optional(),
  name: z.string().min(1).max(100).optional(),
  payload: commandPayloadSchema.optional(),
  pinned: z.boolean().optional(),
  trigger: z
    .string()
    .regex(/^[a-z0-9_-]{1,32}$/)
    .optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePaidPlan("plus");
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const user = guard.user;
  const userId = user.id || user.email;
  const { id } = await params;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = updateCommandSchema.parse(bodyResult.data);
    // Même garde que POST : renommer une commande en « /image » la ferait
    // passer devant la commande système au prochain chargement du menu.
    if (parsed.trigger && isReservedSlashCommandTrigger(parsed.trigger)) {
      return errorResponse("conflict", {
        message: `« /${parsed.trigger} » est une commande système. Choisissez un autre déclencheur.`,
      });
    }
    const updated = await updateCustomCommand({
      data: parsed,
      id,
      userId,
    });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Commande introuvable.",
      });
    }
    return Response.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(err),
      });
    }
    logError("Erreur mise à jour commande", err);
    return errorResponse("internal_error", {
      message: "Erreur lors de la mise à jour de la commande.",
    });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePaidPlan("plus");
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const user = guard.user;
  const userId = user.id || user.email;
  const { id } = await params;

  const deleted = await deleteCustomCommand({ id, userId });
  if (!deleted) {
    return errorResponse("not_found", { message: "Commande introuvable." });
  }

  return Response.json({
    message: "Commande supprimée avec succès",
    success: true,
  });
}
