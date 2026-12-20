import "server-only";

import { and, eq } from "drizzle-orm";
import { type CanonicalTier, isPaidTier } from "@/lib/auth/plan";
import { dbReady } from "@/lib/db/queries/connection";
import { chat, maySettings } from "@/lib/db/schema";
import { type MayAuditAction, recordMayAuditEvent } from "@/lib/may/audit";
import {
  checkComputerVmHealth,
  getOpenComputerIncident,
} from "@/lib/may/computer/health";
import { evaluateMayFeatureFlag } from "@/lib/may/feature-flag";

/**
 * Broker central de l'ordinateur de May (`lib/may/computer/broker.ts`).
 *
 * Garanties :
 * - Point d'entrée unique vérifiant systématiquement forfait Plus/Pro/Max,
 *   feature flag May, cycle de vie `active` (jamais gelé), et disponibilité VM.
 * - Aucun identifiant de machine Instabox, aucun secret ni détail technique
 *   n'est jamais renvoyé au client ou au modèle.
 */

export type ComputerBrokerContext = {
  email: string;
  tier: CanonicalTier;
  userId: string;
};

export type ComputerBrokerGuardResult =
  | { allowed: true; context: ComputerBrokerContext }
  | {
      allowed: false;
      code: "plan_required" | "feature_disabled" | "frozen" | "vm_unavailable";
      message: string;
    };

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Vérifie côté serveur si une conversation appartient à l'utilisateur et est
 * en mode Plan (lecture seule stricte : aucune prise de contrôle interactive).
 */
export async function isChatInPlanMode(
  chatId: string | null | undefined,
  userId: string
): Promise<boolean> {
  if (!chatId || !UUID_PATTERN.test(chatId.trim())) {
    return false;
  }
  const db = await dbReady();
  const [row] = await db
    .select({ mode: chat.mode })
    .from(chat)
    .where(and(eq(chat.id, chatId.trim()), eq(chat.userId, userId)))
    .limit(1);
  return row?.mode === "plan";
}

/**
 * Garde globale de la Machine virtuelle partagée (May, Agent et Plan).
 * Vérifie uniquement le forfait payant (Plus/Pro/Max, jamais Free) et
 * l'absence d'incident VM critique bloquant.
 */
export async function assertComputerAccess(params: {
  email: string;
  tier: CanonicalTier;
  userId: string;
}): Promise<ComputerBrokerGuardResult> {
  if (!isPaidTier(params.tier)) {
    return {
      allowed: false,
      code: "plan_required",
      message:
        "La machine virtuelle cloud est incluse dans les forfaits Plus, Pro et Max.",
    };
  }

  const incident = await getOpenComputerIncident();
  if (
    incident &&
    (incident.kind === "vm_unreachable" || incident.kind === "vm_deleted")
  ) {
    return {
      allowed: false,
      code: "vm_unavailable",
      message: incident.publicMessage,
    };
  }

  return {
    allowed: true,
    context: params,
  };
}

export async function assertComputerOperational(params: {
  email: string;
  tier: CanonicalTier;
  userId: string;
}): Promise<ComputerBrokerGuardResult> {
  const access = await assertComputerAccess(params);
  if (!access.allowed) {
    return access;
  }

  const health = await checkComputerVmHealth({ probeTelemetry: false });
  if (!health.available) {
    return {
      allowed: false,
      code: "vm_unavailable",
      message:
        health.incidentMessage ??
        "La machine virtuelle cloud est momentanément indisponible.",
    };
  }

  return access;
}

export async function assertMayComputerAccess(params: {
  email: string;
  tier: CanonicalTier;
  userId: string;
}): Promise<ComputerBrokerGuardResult> {
  if (!isPaidTier(params.tier)) {
    return {
      allowed: false,
      code: "plan_required",
      message:
        "L'ordinateur de May est inclus dans les forfaits Plus, Pro et Max.",
    };
  }

  const flag = await evaluateMayFeatureFlag({
    email: params.email,
    tier: params.tier,
    userId: params.userId,
  });
  if (!flag.allowed) {
    return {
      allowed: false,
      code: "feature_disabled",
      message: "May n'est pas encore activée sur ce compte.",
    };
  }

  const db = await dbReady();
  const [settingsRow] = await db
    .select({ lifecycleState: maySettings.lifecycleState })
    .from(maySettings)
    .where(eq(maySettings.userId, params.userId))
    .limit(1);

  if (settingsRow && settingsRow.lifecycleState !== "active") {
    return {
      allowed: false,
      code: "frozen",
      message:
        "Votre compte May est gelé suite au passage au forfait Free : l'ordinateur n'est plus disponible.",
    };
  }

  return assertComputerAccess(params);
}

export async function assertMayComputerOperational(params: {
  email: string;
  tier: CanonicalTier;
  userId: string;
}): Promise<ComputerBrokerGuardResult> {
  const access = await assertMayComputerAccess(params);
  if (!access.allowed) {
    return access;
  }

  const health = await checkComputerVmHealth({ probeTelemetry: false });
  if (!health.available) {
    return {
      allowed: false,
      code: "vm_unavailable",
      message:
        health.incidentMessage ??
        "L'ordinateur de May est momentanément indisponible.",
    };
  }

  return access;
}

export async function auditComputerAction(params: {
  action: MayAuditAction;
  detail?: Record<string, unknown>;
  runId?: string | null;
  status?: "completed" | "denied" | "failed" | "pending";
  userId: string;
}): Promise<void> {
  await recordMayAuditEvent({
    action: params.action,
    detail: params.detail,
    runId: params.runId,
    status: params.status,
    userId: params.userId,
  });
}

/**
 * Transforme toute erreur interne ou Instabox en message simple en français
 * sans jamais exposer d'URL interne, d'identifiant VM ni de détail système.
 */
export function toSafeComputerErrorMessage(
  err: unknown,
  fallback = "L'ordinateur de May n'a pas pu terminer cette action."
): string {
  if (err instanceof Error) {
    const msg = err.message;
    // Journalisation serveur (jamais exposée au client ni au modèle) pour
    // faciliter le diagnostic des erreurs VM/Docker/permissions.
    if (msg.trim().length > 0) {
      console.warn(`[may-computer] ${msg.slice(0, 300)}`);
    }
    if (
      /MAY_IMAGE_MISSING|Unable to find image|pull access denied|no such image/i.test(
        msg
      )
    ) {
      return "Erreur technique : l'espace de travail de May n'est pas encore prêt (ce n'est pas un refus d'approbation utilisateur).";
    }
    if (
      /permission denied|operation not permitted|eacces|eperm|unauthorized/i.test(
        msg
      )
    ) {
      return "Erreur technique : les droits système de l'espace de travail de May ont été refusés (ce n'est pas une demande d'approbation utilisateur).";
    }
    // Filtrer tout chemin système ou détail infra accidentel
    if (
      /instabox|169\.254|127\.0\.0\.1|localhost|docker|socket|api[_-]?key|token|ibk_/i.test(
        msg
      )
    ) {
      return fallback;
    }
    if (msg.trim().length > 0 && msg.trim().length <= 240) {
      return msg.trim();
    }
  }
  return fallback;
}
