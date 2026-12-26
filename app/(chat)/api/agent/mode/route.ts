import { z } from "zod";
import { getAgentFlags } from "@/lib/agent/flags";
import { loadAgentSettings, saveAgentSettings } from "@/lib/agent/settings";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { isPaidTier } from "@/lib/auth/plan";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";

// Préférence d'écran d'accueil : Chat ou Agent.
//
// Endpoint volontairement minimal. L'AgentModeProvider est monté au niveau du
// layout, donc cette route est appelée à chaque chargement — or
// /api/agent/settings va chercher le catalogue de modèles chez le fournisseur.
// Dupliquer ici une simple lecture de colonne coûte une requête au lieu d'un
// aller-retour réseau complet, sur chaque page.
//
// L'interface n'est pas une frontière : ce GET renvoie aussi `canUseAgent` pour
// que l'accueil sache s'il a le droit d'afficher l'écran Agent, sans refaire le
// calcul côté client.

const patchSchema = z.object({
  defaultMode: z.enum(["chat", "agent", "plan"]),
});

async function resolveCanUseAgent(
  user: Parameters<typeof resolveEffectiveUserTier>[0]
): Promise<
  { ok: true; canUseAgent: boolean } | { ok: false; response: Response }
> {
  if (!getAgentFlags()["agent.enabled"]) {
    return { canUseAgent: false, ok: true };
  }
  const tierResult = await resolveEffectiveUserTier(user);
  if (!tierResult.ok) {
    return tierResult;
  }
  return { canUseAgent: isPaidTier(tierResult.tier), ok: true };
}

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId, user } = session;

  const [settings, agentAccess] = await Promise.all([
    loadAgentSettings({ userId }),
    resolveCanUseAgent(user),
  ]);
  if (!agentAccess.ok) {
    return agentAccess.response;
  }
  const { canUseAgent } = agentAccess;

  return Response.json(
    {
      canUseAgent,
      // Un « agent » enregistré sur un compte qui n'y a plus droit ne doit pas
      // être resservi : l'accueil retomberait sur Chat de toute façon, autant
      // que la valeur affichée soit cohérente.
      defaultMode: canUseAgent ? settings.defaultMode : "chat",
    },
    { headers: { "Cache-Control": "private, no-cache, no-store" } }
  );
}

export async function PATCH(request: Request) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId, user } = session;

  let patch: z.infer<typeof patchSchema>;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    patch = patchSchema.parse(bodyResult.data);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    return errorResponse("invalid_request", {
      message: "Le corps de la requête doit être un JSON valide.",
    });
  }

  // Même garde que /api/agent/settings : enregistrer « agent » ou « plan » pour
  // un compte qui ne peut pas les utiliser produirait une préférence muette,
  // puis un écran qui ne correspond jamais au réglage.
  if (patch.defaultMode === "agent" || patch.defaultMode === "plan") {
    const agentAccess = await resolveCanUseAgent(user);
    if (!agentAccess.ok) {
      return agentAccess.response;
    }
    if (!agentAccess.canUseAgent) {
      return errorResponse("plan_required", {
        message:
          "Les modes Agent et Plan nécessitent un forfait payant et ne sont pas disponibles sur ce compte.",
      });
    }
  }

  try {
    const settings = await saveAgentSettings({
      patch: { defaultMode: patch.defaultMode },
      userId,
    });
    return Response.json({ defaultMode: settings.defaultMode, success: true });
  } catch (error) {
    console.error("Erreur d'enregistrement du mode par défaut :", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer le mode par défaut.",
    });
  }
}
