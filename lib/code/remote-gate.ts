import "server-only";

import { errorResponse } from "@/lib/api/error-response";
import { isPaidTier } from "@/lib/auth/plan";
import type { MaiUser } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";

/**
 * Garde serveur unique du contrôle à distance (CLI-D13, CLI-D41, RUN-6, P0-3).
 *
 * Règles impératives :
 * 1. Le feature flag `cli.remoteControl` (et `cli.remoteLiveView` pour le flux
 *    quasi direct) doit être actif — défaut sûr à `false`.
 * 2. Seuls les forfaits payants (`plus`, `pro`, `max`) ont accès au contrôle
 *    à distance. Un compte `free` conserve l'exécution locale sur son appareil
 *    et la lecture synchronisée dans le Web, mais toute action distante est
 *    refusée côté serveur avec `403 plan_required`.
 */

export const REMOTE_CONTROL_PLAN_MESSAGE =
  "Le contrôle à distance d'un appareil depuis mAI Web est inclus dans les forfaits Plus, Pro et Max. Le forfait Free autorise uniquement le mode Chat.";

export const REMOTE_CONTROL_DISABLED_MESSAGE =
  "Le contrôle à distance des appareils est actuellement désactivé sur cette instance.";

export type RemoteGateResult =
  { allowed: true; tier: string } | { allowed: false; response: Response };

export async function requireRemoteControlAccess(params: {
  user: MaiUser;
  userId: string;
  requireLiveView?: boolean;
}): Promise<RemoteGateResult> {
  const flags = getCliBridgeFlags();
  if (!flags["cli.remoteControl"]) {
    return {
      allowed: false,
      response: errorResponse("access_denied", {
        details: { flag: "cli.remoteControl" },
        message: REMOTE_CONTROL_DISABLED_MESSAGE,
        status: 403,
      }),
    };
  }
  if (params.requireLiveView && !flags["cli.remoteLiveView"]) {
    return {
      allowed: false,
      response: errorResponse("access_denied", {
        details: { flag: "cli.remoteLiveView" },
        message:
          "La vue quasi directe des runs distants est actuellement désactivée sur cette instance.",
        status: 403,
      }),
    };
  }

  const tierResolution = await resolveEffectiveUserTier(params.user);
  if (!tierResolution.ok) {
    return { allowed: false, response: tierResolution.response };
  }

  if (!isPaidTier(tierResolution.tier)) {
    return {
      allowed: false,
      response: errorResponse("plan_required", {
        details: {
          localExecutionAllowed: true,
          requiredMinTier: "plus",
          upgradeUrl: MAI_UPGRADE_URL,
        },
        message: REMOTE_CONTROL_PLAN_MESSAGE,
      }),
    };
  }

  return { allowed: true, tier: tierResolution.tier };
}
