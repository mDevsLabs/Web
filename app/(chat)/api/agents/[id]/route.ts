import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import { deleteAgent, getAgentById, updateAgent } from "@/lib/db/queries";

const updateAgentSchema = z.object({
  cloudFileUrls: z.array(z.string()).max(10).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  defaultModelId: z.string().min(1).max(200).optional(),
  description: z.string().max(500).optional(),
  icon: z.string().max(50).optional(),
  instructions: z.string().min(1).max(5000).optional(),
  maxTokens: z.number().int().min(1).max(1_000_000).nullable().optional(),
  mcpServerIds: z.array(z.string().min(1)).max(10).optional(),
  memoryMode: z.enum(["global", "custom"]).optional(),
  name: z.string().min(1).max(100).optional(),
  pinned: z.boolean().optional(),
  skillIds: z.array(z.string().min(1)).max(10).optional(),
  starterPrompts: z.array(z.string().min(1).max(500)).max(10).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  topP: z.number().min(0).max(1).nullable().optional(),
  welcomeMessage: z.string().max(2000).nullable().optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const user = guard.user;
  const userId = user.id || user.email;
  const { id } = await params;
  const found = await getAgentById({ id, userId });
  // Allow fetching own agent or public template fallback via same id? Only own for now
  if (!found) {
    return errorResponse("not_found", {
      message: "Modèle d'agent introuvable.",
    });
  }
  return Response.json(found);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAuthenticatedTier();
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
    const json = bodyResult.data;
    const parsed = updateAgentSchema.parse(json);
    if (parsed.instructions) {
      parsed.instructions = parsed.instructions.slice(0, 5000);
    }
    const updated = await updateAgent({ data: parsed as any, id, userId });
    if (!updated) {
      return errorResponse("not_found", {
        message: "Modèle d'agent introuvable.",
      });
    }
    return Response.json(updated);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      const issues = err.issues
        .map((e: any) => `${e.path.join(".") || "champ"}: ${e.message}`)
        .join(" • ");
      return errorResponse("invalid_request", {
        message: `Données invalides : ${issues}`,
      });
    }
    logError("Erreur mise à jour agent", err);
    return errorResponse("internal_error", {
      message: "Erreur lors de la mise à jour du modèle d'agent.",
    });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const user = guard.user;
  const userId = user.id || user.email;
  const { id } = await params;
  const deleted = await deleteAgent({ id, userId });
  if (!deleted) {
    return errorResponse("not_found", {
      message: "Modèle d'agent introuvable.",
    });
  }
  return Response.json({ message: "Modèle d'agent supprimé", success: true });
}
