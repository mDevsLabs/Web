import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import {
  createAgent,
  createAgentWithinLimit,
  getAgentsByUserId,
} from "@/lib/db/queries";
import { agentQuotaMessage, getTierAgentLimit } from "@/lib/plans/tier-limits";

const createAgentSchema = z.object({
  cloudFileUrls: z
    .array(z.string().url().or(z.string().min(1)))
    .max(10)
    .optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  defaultModelId: z.string().min(1).max(200).optional(),
  description: z.string().max(500).optional(),
  icon: z.string().max(50).optional(),
  instructions: z.string().min(1).max(5000),
  maxTokens: z.number().int().min(1).max(1_000_000).nullable().optional(),
  mcpServerIds: z.array(z.string().min(1)).max(10).optional(),
  memoryMode: z.enum(["global", "custom"]).optional(),
  name: z.string().min(1).max(100),
  pinned: z.boolean().optional(),
  skillIds: z.array(z.string().min(1)).max(10).optional(),
  starterPrompts: z.array(z.string().min(1).max(500)).max(10).optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  topP: z.number().min(0).max(1).nullable().optional(),
  welcomeMessage: z.string().max(2000).nullable().optional(),
});

export async function GET() {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const user = guard.user;
  const userId = user.id || user.email;
  const agents = await getAgentsByUserId({ userId });
  // La limite dépend du forfait (Free 8 / Plus 15 / Pro 25 / Max illimité) : elle
  // est renvoyée avec la liste pour que chaque affichage affiche la bonne valeur
  // sans avoir à refaire un appel de résolution de forfait.
  return Response.json({
    agents,
    limit: getTierAgentLimit(guard.tier),
  });
}

export async function POST(request: Request) {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const user = guard.user;
  const userId = user.id || user.email;

  // Quota d'agents : Free 8 / Plus 15 / Pro 25 / Max illimité (null = pas de contrôle).
  // Le comptage et l'insertion sont ATOMIQUES : deux créations concurrentes
  // avec une seule place restante ne peuvent pas la dépasser.
  const agentLimit = getTierAgentLimit(guard.tier);

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = createAgentSchema.parse(json);
    const input = {
      ...parsed,
      instructions: parsed.instructions.slice(0, 5000),
      userId,
    };

    if (agentLimit === null) {
      const created = await createAgent(input);
      return Response.json(created, { status: 201 });
    }

    const outcome = await createAgentWithinLimit(input, agentLimit);
    if (outcome.status === "limit_reached") {
      const used = (await getAgentsByUserId({ userId })).length;
      return errorResponse("quota_exceeded", {
        details: { limit: agentLimit, used },
        message: agentQuotaMessage(agentLimit),
        status: 403,
      });
    }
    return Response.json(outcome.agent, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      const issues = err.issues
        .map((e: any) => `${e.path.join(".") || "champ"}: ${e.message}`)
        .join(" • ");
      return errorResponse("invalid_request", {
        message: `Données invalides : ${issues}`,
      });
    }
    logError("Erreur création agent", err);
    return errorResponse("internal_error", {
      message: "Erreur lors de la création du modèle d'agent.",
    });
  }
}
