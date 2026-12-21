import type { AgentMode } from "@/lib/agent/channel";

/**
 * Modèle de permissions granulaires mAI Tools 1.0.0.
 *
 * Module volontairement pur (client-safe) : les libellés, le contrôle de mode
 * et la détection d'élargissement de permissions lors d'une mise à jour sont
 * partagés entre le serveur (qui tranche) et l'interface (qui affiche).
 */

export const APP_PERMISSIONS = [
  "read",
  "write",
  "create",
  "delete",
  "sensitive",
  "personal_data",
  "network",
  "desktop_local",
] as const;

export type AppPermission = (typeof APP_PERMISSIONS)[number];

export const TOOL_EFFECTS = [
  "read",
  "write",
  "create",
  "delete",
  "sensitive",
] as const;

export type ToolEffect = (typeof TOOL_EFFECTS)[number];

export type ExecutionRuntime = "cloud" | "local";

export type ToolApprovalPolicy =
  "always_ask" | "session_allow" | "auto_read" | "auto_write_may";

export const APP_PERMISSION_META: Record<
  AppPermission,
  {
    description: string;
    label: string;
    requiresExplicitConsent: boolean;
    tone: "default" | "info" | "warning" | "destructive";
  }
> = {
  create: {
    description: "Créer de nouvelles ressources (tickets, fichiers, messages).",
    label: "Création",
    requiresExplicitConsent: true,
    tone: "warning",
  },
  delete: {
    description:
      "Supprimer définitivement des ressources. Confirmation obligatoire à chaque appel.",
    label: "Suppression",
    requiresExplicitConsent: true,
    tone: "destructive",
  },
  desktop_local: {
    description:
      "Accéder au système local sur mAI Desktop (fichiers, terminal, Git, LSP).",
    label: "Accès local Desktop",
    requiresExplicitConsent: true,
    tone: "warning",
  },
  network: {
    description: "Contacter des services externes sur les hôtes autorisés.",
    label: "Accès réseau",
    requiresExplicitConsent: false,
    tone: "info",
  },
  personal_data: {
    description: "Consulter des données personnelles ou liées à votre compte.",
    label: "Données personnelles",
    requiresExplicitConsent: true,
    tone: "warning",
  },
  read: {
    description: "Consulter des informations sans rien modifier.",
    label: "Lecture",
    requiresExplicitConsent: false,
    tone: "default",
  },
  sensitive: {
    description:
      "Effectuer une action sensible ou irréversible. Confirmation obligatoire à chaque appel.",
    label: "Actions sensibles",
    requiresExplicitConsent: true,
    tone: "destructive",
  },
  write: {
    description: "Modifier des ressources existantes sur un service ou projet.",
    label: "Écriture",
    requiresExplicitConsent: true,
    tone: "warning",
  },
};

export function isAppPermission(value: unknown): value is AppPermission {
  return (
    typeof value === "string" &&
    (APP_PERMISSIONS as readonly string[]).includes(value)
  );
}

/**
 * Une opération destructive (`delete`), `sensitive`, ou comportant un effet
 * interdit en automatique (envoi externe, paiement, changement de permissions
 * ou de sécurité) ne peut JAMAIS être exécutée automatiquement ni mémorisée
 * pour la session.
 */
export function isAlwaysAskEffect(
  effects: readonly ToolEffect[],
  flags?: {
    isExternalSend?: boolean;
    isPayment?: boolean;
    isPermissionChange?: boolean;
    isSecurityChange?: boolean;
  }
): boolean {
  return (
    effects.includes("delete") ||
    effects.includes("sensitive") ||
    Boolean(flags?.isExternalSend) ||
    Boolean(flags?.isPayment) ||
    Boolean(flags?.isPermissionChange) ||
    Boolean(flags?.isSecurityChange)
  );
}

export function isStrictlyReadOnlyEffects(
  effects: readonly ToolEffect[]
): boolean {
  return effects.length > 0 && effects.every((effect) => effect === "read");
}

/**
 * Résout la politique d'approbation effective d'un outil en mode Agent.
 * Les opérations `delete` / `sensitive` forcent toujours `always_ask`.
 */
export function resolveEffectiveToolPolicy(params: {
  effects: readonly ToolEffect[];
  userPolicy?: ToolApprovalPolicy | null;
}): ToolApprovalPolicy {
  if (isAlwaysAskEffect(params.effects)) {
    return "always_ask";
  }
  if (isStrictlyReadOnlyEffects(params.effects)) {
    return params.userPolicy === "always_ask" ? "always_ask" : "auto_read";
  }
  if (params.userPolicy === "session_allow") {
    return "session_allow";
  }
  return "always_ask";
}

export type ToolAccessDecision =
  | { allowed: true; approvalPolicy: ToolApprovalPolicy }
  | {
      allowed: false;
      reason:
        | "mode_readonly_violation"
        | "chat_mutation_blocked"
        | "runtime_incompatible"
        | "permission_revoked"
        | "model_no_tools";
    };

/**
 * Garde centrale d'accès d'un outil selon :
 * - le mode actif (`chat`, `agent`, `plan`),
 * - le runtime (`cloud`, `local`),
 * - les permissions révoquées par l'utilisateur sur l'installation,
 * - le support tool-calling du modèle.
 */
export function evaluateToolAccess(params: {
  connectorId?: string | null;
  effects: readonly ToolEffect[];
  environments: readonly ExecutionRuntime[];
  isExternalSend?: boolean;
  isPayment?: boolean;
  isPermissionChange?: boolean;
  isSecurityChange?: boolean;
  mayConnectorCategories?: Readonly<Record<string, boolean>> | null;
  mode: AgentMode;
  modelSupportsTools: boolean;
  requiredPermissions: readonly AppPermission[];
  revokedPermissions?: readonly string[];
  runtime: ExecutionRuntime;
  userPolicy?: ToolApprovalPolicy | null;
}): ToolAccessDecision {
  if (!params.modelSupportsTools) {
    return { allowed: false, reason: "model_no_tools" };
  }
  if (!params.environments.includes(params.runtime)) {
    return { allowed: false, reason: "runtime_incompatible" };
  }
  if (
    params.runtime === "cloud" &&
    params.requiredPermissions.includes("desktop_local")
  ) {
    return { allowed: false, reason: "runtime_incompatible" };
  }

  const revoked = new Set(params.revokedPermissions ?? []);
  for (const perm of params.requiredPermissions) {
    if (revoked.has(perm)) {
      return { allowed: false, reason: "permission_revoked" };
    }
  }

  const sensitiveFlags = {
    isExternalSend: params.isExternalSend,
    isPayment: params.isPayment,
    isPermissionChange: params.isPermissionChange,
    isSecurityChange: params.isSecurityChange,
  };

  // Règle impérative : Plan est strictement en lecture seule, sans exception.
  if (params.mode === "plan") {
    if (
      !isStrictlyReadOnlyEffects(params.effects) ||
      params.requiredPermissions.some(
        (p) =>
          p === "write" || p === "create" || p === "delete" || p === "sensitive"
      )
    ) {
      return { allowed: false, reason: "mode_readonly_violation" };
    }
    return { allowed: true, approvalPolicy: "auto_read" };
  }

  // Chat ne peut jamais exécuter de mutation externe interdite.
  if (params.mode === "chat") {
    if (!isStrictlyReadOnlyEffects(params.effects)) {
      return { allowed: false, reason: "chat_mutation_blocked" };
    }
    return { allowed: true, approvalPolicy: "auto_read" };
  }

  // Mode May (fail-closed) : lecture auto, écritures non destructives uniquement
  // si la catégorie du connecteur est explicitement activée par l'utilisateur.
  // Les actions sensibles/destructives/envoi externe restent toujours `always_ask`.
  if (params.mode === "may") {
    if (isAlwaysAskEffect(params.effects, sensitiveFlags)) {
      return { allowed: true, approvalPolicy: "always_ask" };
    }
    if (isStrictlyReadOnlyEffects(params.effects)) {
      return {
        allowed: true,
        approvalPolicy:
          params.userPolicy === "always_ask" ? "always_ask" : "auto_read",
      };
    }
    const categoryKey = params.connectorId?.trim();
    if (
      categoryKey &&
      params.mayConnectorCategories &&
      params.mayConnectorCategories[categoryKey] === true
    ) {
      return { allowed: true, approvalPolicy: "auto_write_may" };
    }
    return { allowed: true, approvalPolicy: "always_ask" };
  }

  // Mode Agent : toutes les capacités compatibles avec le runtime, sous
  // contrôle de la politique d'approbation (always_ask forcé sur sensibles).
  if (isAlwaysAskEffect(params.effects, sensitiveFlags)) {
    return { allowed: true, approvalPolicy: "always_ask" };
  }
  return {
    allowed: true,
    approvalPolicy: resolveEffectiveToolPolicy({
      effects: params.effects,
      userPolicy: params.userPolicy,
    }),
  };
}

/**
 * Calcule une empreinte déterministe des permissions pour comparer deux
 * versions d'une application et détecter tout élargissement.
 */
export function canonicalPermissionList(
  permissions: readonly AppPermission[]
): AppPermission[] {
  const unique = new Set<AppPermission>(permissions);
  return APP_PERMISSIONS.filter((p) => unique.has(p));
}

export function diffPermissions(params: {
  next: readonly AppPermission[];
  previous: readonly AppPermission[];
}): {
  added: AppPermission[];
  expanded: boolean;
  removed: AppPermission[];
} {
  const prevSet = new Set(params.previous);
  const nextSet = new Set(params.next);
  const added = APP_PERMISSIONS.filter(
    (p) => nextSet.has(p) && !prevSet.has(p)
  );
  const removed = APP_PERMISSIONS.filter(
    (p) => prevSet.has(p) && !nextSet.has(p)
  );
  return {
    added,
    expanded: added.length > 0,
    removed,
  };
}
