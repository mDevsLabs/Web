import { z } from "zod";
import { AGENT_MODES } from "@/lib/agent/channel";
import { getAgentFlags } from "@/lib/agent/flags";
import {
  loadAgentSettings,
  saveAgentSettings,
  toToolCategories,
} from "@/lib/agent/settings";
import { AGENT_TOOL_CATALOG } from "@/lib/agent/tools/catalog";
import { fetchUserModels } from "@/lib/ai/models.server";
import { getAgentModelsForTier } from "@/lib/ai/registry";
import { REASONING_LEVELS } from "@/lib/ai/registry/reasoning";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { isPaidTier, normalizeTier } from "@/lib/auth/plan";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { getPersistedTier } from "@/lib/db/users";
import { getProjectAccess } from "@/lib/projects/access";

const patchSchema = z.object({
  // `autonomy` a disparu du contrat : elle n'est plus un réglage. Le serveur
  // l'impose à « standard », un corps qui l'enverrait serait rejeté par zod
  // plutôt que d'être silencieusement accepté puis ignoré.
  //
  // Préférence de mode d'écran. Elle ne décide que de l'affichage au premier
  // écran ; l'accès réel reste filtré par resolveChatExperience, et le PATCH
  // refuse "agent" aux comptes qui n'y ont pas droit (garde plus bas).
  defaultMode: z.enum(AGENT_MODES).optional(),
  defaultModel: z.string().min(1).max(200).nullable().optional(),
  defaultProjectId: z.string().uuid().nullable().optional(),
  enabledCategories: z.array(z.string().max(40)).max(12).nullable().optional(),
  // Confort d'affichage : objet partiel, fusionné côté serveur.
  preferences: z
    .object({
      activityDays: z.union([z.literal(7), z.literal(30)]),
      notifyBrowser: z.boolean(),
      showPlan: z.boolean(),
      timelineDensity: z.enum(["compact", "detailed"]),
    })
    .partial()
    .optional(),
  // Les sept niveaux du fournisseur, ou null pour hériter du niveau global
  // de compte défini dans user_preferences.
  reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
  toolPolicies: z
    .record(z.string().max(80), z.enum(["auto", "ask", "off"]))
    .optional(),
});

// Paramètres → Agent : la route renvoie aussi les capacités réellement
// disponibles (modèles compatibles, outils, flags) pour que l'interface
// n'affiche jamais un réglage inopérant.
export async function GET() {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId, user } = session;

  const [settings, models] = await Promise.all([
    loadAgentSettings({ userId }),
    fetchUserModels(),
  ]);

  const flags = getAgentFlags();
  // Le forfait qui décide des capacités affichées est celui PERSISTÉ dans
  // `users.tier`. Le lire depuis la session (JWT ou cache mémoire de 2 minutes)
  // affichait les capacités de l'ancien forfait : un utilisateur venant de
  // passer en Plus continuait de voir l'interface Free (et réciproquement).
  const persistedTier = await getPersistedTier({ userId }).catch(() => null);
  const tier = normalizeTier(
    persistedTier?.ok ? persistedTier.tier : user.tier
  );

  return Response.json(
    {
      agentModels: getAgentModelsForTier(models, tier),
      flags,
      settings,
      // Le tier est renvoyé pour que l'interface masque ce que le compte ne peut
      // pas utiliser (préférence « Agent » comme écran par défaut), au lieu
      // d'afficher un réglage que le serveur refuserait.
      tier,
      tools: Object.values(AGENT_TOOL_CATALOG).map((tool) => ({
        category: tool.category,
        defaultPermission: tool.permissions.default,
        description: tool.description,
        id: tool.id,
        impact:
          tool.permissions.impact ??
          (tool.permissions.destructive
            ? "deletion"
            : tool.permissions.readOnly
              ? "read"
              : "external_mutation"),
        name: tool.name,
      })),
    },
    {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    }
  );
}

export async function PATCH(request: Request) {
  const session = await requireUser();
  if (!session) {
    return unauthorizedResponse();
  }
  const { userId } = session;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const patch = patchSchema.parse(bodyResult.data);
    const models = await fetchUserModels();
    const persistedTier = await getPersistedTier({ userId });
    const tier = normalizeTier(
      persistedTier.ok ? persistedTier.tier : session.user.tier
    );
    if (patch.defaultModel) {
      const model = models.find(
        (candidate) => candidate.id === patch.defaultModel
      );
      const entry = model
        ? getAgentModelsForTier([model], tier).find(
            (candidate) => candidate.id === patch.defaultModel
          )
        : undefined;
      if (!entry) {
        return errorResponse("invalid_request", {
          message: "Ce modèle n'est pas disponible avec votre forfait.",
        });
      }
    }
    if (patch.defaultProjectId) {
      const project = await getProjectAccess({
        projectId: patch.defaultProjectId,
        userEmail: session.user.email,
        userId,
      });
      if (!project) {
        return errorResponse("invalid_request", {
          message: "Ce projet ne vous est pas accessible.",
        });
      }
    }
    if (
      patch.enabledCategories &&
      patch.enabledCategories.length > 0 &&
      (toToolCategories(patch.enabledCategories)?.length ?? 0) === 0
    ) {
      return errorResponse("invalid_request", {
        message: "La liste des catégories Agent est invalide.",
      });
    }
    // « Agent » ou « Plan » comme écran par défaut n'a de sens que pour un
    // compte qui peut réellement les utiliser. Refuser ici plutôt que dans
    // l'interface : le client n'est pas une frontière, et
    // resolveChatExperience retomberait de toute façon sur Chat.
    if (patch.defaultMode === "agent" || patch.defaultMode === "plan") {
      if (!getAgentFlags()["agent.enabled"]) {
        return errorResponse("access_denied", {
          message:
            "Les modes Agent et Plan ne sont pas disponibles sur ce compte.",
        });
      }
      if (!isPaidTier(tier)) {
        return errorResponse("plan_required", {
          message: `Les modes Agent et Plan nécessitent un forfait payant. Votre forfait actuel (${tier}) autorise uniquement le mode Chat.`,
        });
      }
    }
    const settings = await saveAgentSettings({
      patch: {
        defaultMode: patch.defaultMode,
        defaultModel: patch.defaultModel,
        defaultProjectId: patch.defaultProjectId,
        enabledCategories:
          patch.enabledCategories === undefined
            ? undefined
            : toToolCategories(patch.enabledCategories),
        reasoningLevel: patch.reasoningLevel,
        toolPolicies: patch.toolPolicies,
      },
      userId,
    });

    return Response.json({ settings, success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    console.error("Erreur mise à jour des paramètres Agent :", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer les paramètres Agent.",
    });
  }
}
