import "server-only";

import { eq } from "drizzle-orm";
import { errorResponse } from "@/lib/api/error-response";
import {
  type CanonicalTier,
  isPaidTier,
  type PaidTier,
  parseCanonicalTier,
} from "@/lib/auth/plan";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import type { MaiUser } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import { extractBearerToken } from "@/lib/code/auth-bearer";
import { MAI_UPGRADE_URL } from "@/lib/constants";
import { dbReady } from "@/lib/db/queries/connection";
import { maySettings } from "@/lib/db/schema";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";
import type { MayLifecycleState } from "@/lib/may/contracts";
import { evaluateMayFeatureFlag } from "@/lib/may/feature-flag";

/**
 * Garde serveur unique de May.
 *
 * Règles impératives :
 * 1. Authentification obligatoire.
 * 2. Plan payant strict (`plus`, `pro`, `max`) — aucune exception Desktop Free.
 * 3. Feature flag serveur vérifié (compte de dogfooding ou forfait ouvert).
 * 4. Cycle de vie : un compte `frozen` (après downgrade) garde uniquement
 *    l'accès en lecture, recherche et export pendant son délai de grâce ;
 *    aucune écriture ni génération n'est autorisée. Seule exception : la
 *    révocation d'un lien public existant, qui ne fait que réduire l'exposition.
 */

export const MAY_PLAN_REQUIRED_MESSAGE =
  "May est réservée aux forfaits mAI Plus, Pro et Max.";

export const MAY_FLAG_REQUIRED_MESSAGE =
  "May n'est pas encore activée sur votre compte.";

export const MAY_FROZEN_WRITE_MESSAGE =
  "May est actuellement gelée suite au passage au forfait Free. Vous pouvez lire et exporter votre fil, ou vous réabonner pour reprendre.";

export type MayAccessContext = {
  email: string;
  lifecycleState: MayLifecycleState;
  tier: CanonicalTier;
  user: MaiUser;
  userId: string;
};

export type MayAccessResult =
  | { allowed: true; context: MayAccessContext }
  | { allowed: false; response: Response };

export async function requireMayAccess(options?: {
  /** Autorise un compte gelé (downgradé Free en délai de grâce) en lecture, export et révocation de lien public. */
  allowFrozenRead?: boolean;
  /** Ignore la vérification de flag uniquement pour les lectures de statut/export gelé. */
  bypassFlagWhenFrozen?: boolean;
  /** Requête HTTP optionnelle pour accepter un jeton Bearer CLI (`mai may`). */
  request?: Request;
}): Promise<MayAccessResult> {
  const bearer = options?.request ? extractBearerToken(options.request) : null;
  if (bearer && !getCliBridgeFlags()["cli.may"]) {
    return {
      allowed: false,
      response: errorResponse("access_denied", {
        message: "L'accès à May depuis le CLI est actuellement désactivé.",
        status: 403,
      }),
    };
  }
  const session = bearer ? await requireUser(bearer) : await requireUser();
  if (!session) {
    return { allowed: false, response: unauthorizedResponse() };
  }

  const tierResolution = await resolveEffectiveUserTier(session.user);
  if (!tierResolution.ok) {
    return { allowed: false, response: tierResolution.response };
  }

  const tier = tierResolution.tier;

  // Vérification éventuelle d'un état gelé existant (délai de grâce post-downgrade)
  let lifecycleState: MayLifecycleState = "active";
  let hasSettings = false;
  try {
    const db = await dbReady();
    const [row] = await db
      .select({ lifecycleState: maySettings.lifecycleState })
      .from(maySettings)
      .where(eq(maySettings.userId, session.userId))
      .limit(1);
    if (row) {
      hasSettings = true;
      lifecycleState = row.lifecycleState as MayLifecycleState;
    }
  } catch {
    // Lecture défensive : la suite de la garde reste fail-closed sur le forfait.
  }

  const isPaid = isPaidTier(tier);

  // Cas 1 : compte Free
  if (!isPaid) {
    const isFrozen =
      hasSettings &&
      (lifecycleState === "frozen" || lifecycleState === "deletion_scheduled");
    if (options?.allowFrozenRead && isFrozen) {
      return {
        allowed: true,
        context: {
          email: session.user.email,
          lifecycleState,
          tier,
          user: session.user,
          userId: session.userId,
        },
      };
    }

    return {
      allowed: false,
      response: errorResponse("plan_required", {
        details: {
          mayFrozen: isFrozen,
          upgradeUrl: MAI_UPGRADE_URL,
        },
        message: isFrozen
          ? MAY_FROZEN_WRITE_MESSAGE
          : MAY_PLAN_REQUIRED_MESSAGE,
      }),
    };
  }

  // Cas 2 : compte payant -> contrôle feature flag
  const flag = await evaluateMayFeatureFlag({
    email: session.user.email,
    tier,
    userId: session.userId,
  });
  if (!flag.allowed) {
    return {
      allowed: false,
      response: errorResponse("access_denied", {
        details: { flagReason: flag.reason },
        message: MAY_FLAG_REQUIRED_MESSAGE,
        status: 403,
      }),
    };
  }

  // Cas 3 : cycle de vie gelé sur un compte payant en attente de dégel
  if (
    !options?.allowFrozenRead &&
    (lifecycleState === "frozen" || lifecycleState === "deletion_scheduled")
  ) {
    return {
      allowed: false,
      response: errorResponse("access_denied", {
        details: { lifecycleState, upgradeUrl: MAI_UPGRADE_URL },
        message: MAY_FROZEN_WRITE_MESSAGE,
        status: 403,
      }),
    };
  }

  return {
    allowed: true,
    context: {
      email: session.user.email,
      lifecycleState,
      tier: parseCanonicalTier(tier) ?? ("plus" as PaidTier),
      user: session.user,
      userId: session.userId,
    },
  };
}
