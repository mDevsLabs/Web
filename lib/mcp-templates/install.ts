import "server-only";

import { tierMeetsMinimum } from "@/lib/auth/plan";
import {
  createMcpServer,
  getMcpServerByTemplateId,
  getUserMcpPrefs,
} from "@/lib/db/queries";
import {
  assertMcpRuntimeEnabled,
  toMcpRuntimePreferences,
} from "@/lib/mcp/policy";
import { linkMcpServerAsPlugin } from "@/lib/plugins/core/user-plugin-store";
import { getMcpTemplate } from "./catalog";
import { isSupportedMcpOAuthTemplateId } from "./oauth-allowlist";
import type { McpTemplateManifest } from "./types";

// Installation d'un modèle MCP : une seule implémentation pour la route
// `/api/mcp/templates` (écran /mcp) et `/api/mcp/templates/install` (page
// Applications → MCP). Aucun secret n'est écrit ici : la configuration est
// créée sans token, désactivée tant qu'un credential requis manque, et
// l'utilisateur renseigne ensuite les valeurs via le stockage chiffré.
export type McpTemplateInstallFailure = {
  code:
    | "access_denied"
    | "conflict"
    | "internal_error"
    | "not_found"
    | "plan_required";
  message: string;
  ok: false;
};

export type McpTemplateInstallSuccess = {
  ok: true;
  /** Un serveur issu de ce modèle existait déjà : rien n'a été dupliqué. */
  alreadyInstalled: boolean;
  message: string;
  server: Awaited<ReturnType<typeof createMcpServer>>;
  template: McpTemplateManifest;
  /** Des credentials restent à renseigner avant activation. */
  requiresConfiguration: boolean;
};

export type McpTemplateInstallResult =
  | McpTemplateInstallSuccess
  | McpTemplateInstallFailure;

export function splitTemplateArgs(args?: string): string[] {
  return args ? args.split(" ").filter(Boolean) : [];
}

export function templateRequiresConfiguration(
  template: McpTemplateManifest
): boolean {
  return (
    template.authType === "oauth2" ||
    template.credentials.some((credential) => credential.required)
  );
}

async function rememberAsPlugin(
  server: Awaited<ReturnType<typeof createMcpServer>>
) {
  try {
    await linkMcpServerAsPlugin(server);
  } catch (error) {
    console.error(
      "[plugins] lien du serveur MCP ignoré",
      error instanceof Error ? error.message : "erreur"
    );
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

export async function installMcpTemplate(params: {
  templateId: string;
  tier: string | null | undefined;
  userId: string;
}): Promise<McpTemplateInstallResult> {
  const template = getMcpTemplate(params.templateId);
  if (!template) {
    return {
      code: "not_found",
      message: "Modèle MCP introuvable.",
      ok: false,
    };
  }

  if (!tierMeetsMinimum(params.tier, template.minTier)) {
    return {
      code: "plan_required",
      message: `Ce modèle nécessite le forfait ${template.minTier}.`,
      ok: false,
    };
  }

  // Intégration OAuth non encore câblée dans le registre serveur :
  // on maintient un refus explicite au lieu de créer un serveur inerte.
  if (
    template.activation === "requires_oauth_flow" ||
    (template.authType === "oauth2" &&
      !isSupportedMcpOAuthTemplateId(template.id))
  ) {
    return {
      code: "conflict",
      message: `« ${template.name} » utilise un flux OAuth 2.0 interactif qui n'est pas encore pris en charge par mAI Web. Consultez la fiche du modèle pour l'alternative recommandée.`,
      ok: false,
    };
  }
  if (template.activation === "requires_vetted_stdio") {
    return {
      code: "conflict",
      message: `« ${template.name} » nécessite un wrapper MCP stdio vérifié par l'infrastructure. L'exécution de « ${template.command ?? "npx"} » est volontairement désactivée.`,
      ok: false,
    };
  }

  try {
    const prefs = await getUserMcpPrefs(params.userId);
    if (prefs.globalKillSwitch) {
      return {
        code: "access_denied",
        message: "MCP désactivé globalement par l'administrateur.",
        ok: false,
      };
    }
    if (template.transport === "stdio" && !prefs.allowStdio) {
      return {
        code: "access_denied",
        message: "Transport stdio désactivé dans vos paramètres MCP.",
        ok: false,
      };
    }

    try {
      assertMcpRuntimeEnabled(
        {
          args: splitTemplateArgs(template.args),
          command: template.command,
          env: template.env,
          isEnabled: true,
          transport: template.transport,
        },
        toMcpRuntimePreferences(prefs)
      );
    } catch (error) {
      return {
        code: "access_denied",
        message:
          error instanceof Error
            ? error.message
            : "Configuration MCP refusée par la politique de sécurité.",
        ok: false,
      };
    }
  } catch {
    // Fail closed : sans lecture des préférences, on ne peut pas affirmer que
    // le kill-switch ou le veto stdio est respecté.
    return {
      code: "internal_error",
      message:
        "Impossible de vérifier les préférences MCP. Réessayez dans un instant.",
      ok: false,
    };
  }

  // Installation idempotente : un serveur déjà issu de ce modèle est réutilisé
  // (index unique partiel « McpServer_userId_templateId_key », migration 0019).
  const existing = await getMcpServerByTemplateId({
    templateId: template.id,
    userId: params.userId,
  });
  if (existing) {
    await rememberAsPlugin(existing);
    return {
      alreadyInstalled: true,
      message: `Le serveur « ${existing.name} » est déjà installé depuis ce modèle.`,
      ok: true,
      requiresConfiguration: !existing.isEnabled,
      server: existing,
      template,
    };
  }

  const requiresConfiguration = templateRequiresConfiguration(template);
  const readOnlyPolicy =
    template.readOnly && template.requireApproval === "always_allow";

  let server: Awaited<ReturnType<typeof createMcpServer>>;
  try {
    server = await createMcpServer({
      args: splitTemplateArgs(template.args),
      authType: template.authType,
      command: template.command ?? undefined,
      description: template.description,
      // Uniquement des variables NON sensibles déclarées par le modèle.
      env: template.env ?? undefined,
      icon: template.icon.name.toLowerCase(),
      // Un serveur qui attend un token n'est pas activé tant qu'il manque : cela
      // évite des appels voués à l'échec et un faux état « connecté ».
      isEnabled: !requiresConfiguration,
      name: template.name,
      rateLimitPerMin: 60,
      requireApproval: readOnlyPolicy
        ? "always_allow"
        : template.requireApproval,
      templateId: template.id,
      timeoutMs: 20_000,
      transport: template.transport,
      url: template.url ?? undefined,
      userId: params.userId,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const concurrent = await getMcpServerByTemplateId({
        templateId: template.id,
        userId: params.userId,
      });
      if (concurrent) {
        await rememberAsPlugin(concurrent);
        return {
          alreadyInstalled: true,
          message: `Le serveur « ${concurrent.name} » est déjà installé depuis ce modèle.`,
          ok: true,
          requiresConfiguration: !concurrent.isEnabled,
          server: concurrent,
          template,
        };
      }
    }
    return {
      code: "internal_error",
      message:
        "L'installation du serveur MCP a échoué. Réessayez dans un instant.",
      ok: false,
    };
  }

  await rememberAsPlugin(server);
  return {
    alreadyInstalled: false,
    message: requiresConfiguration
      ? template.authType === "oauth2"
        ? `Serveur « ${template.name} » préparé (en attente d'autorisation OAuth). Finalisez la connexion via le bouton OAuth.`
        : `Serveur « ${template.name} » installé (désactivé). Renseignez ${
            template.credentials.filter((credential) => credential.required)
              .length > 1
              ? "les tokens"
              : "le token"
          } dans la fiche du serveur, puis activez-le.`
      : `Serveur « ${template.name} » installé et activé.`,
    ok: true,
    requiresConfiguration,
    server,
    template,
  };
}
