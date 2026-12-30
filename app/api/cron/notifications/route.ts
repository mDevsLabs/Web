/**
 * ============================================================================
 * POST /api/cron/notifications — tick de réplication des notifications
 * ============================================================================
 *
 * POURQUOI UN TICK
 *
 * La table `Notification` de l'hôte est l'unique source de vérité de l'état
 * lu/non lu (migration 0063). Les notifications Vibe y sont RÉPLIQUÉES —
 * mais pas par le navigateur : une page ouverte ne garantit rien, et un
 * événement reçu pendant que l'application était fermée doit exister au
 * réveil.
 *
 * Le tick est idempotent : la réplication passe par un `ON CONFLICT DO
 * NOTHING` sur `(origin, sourceId)`, donc un rejeu ne duplique rien. Le
 * retard de cinq minutes est le seul coût, et c'est celui qu'ont déjà les
 * notifications planifiées de mAI.
 *
 * CE QUE LE TICK NE FAIT PAS
 *
 * Il n'écrit JAMAIS dans les tables de Vibe. Vibe appartient au backend Val
 * Town (qui fait du DDL à la volée) : la politique de l'hôte est « lecture
 * seule sur les tables d'autrui ». Ce tick LIT la source et ÉCRIT dans la
 * table de l'hôte.
 *
 * L'IDENTITÉ
 *
 * L'hôte identifie un compte par une chaîne, Vibe par un entier. Le pont
 * est l'email, seule clé commune aux deux bases. Un compte sans email
 * n'est pas répliqué : c'est journalisé, jamais deviné.
 *
 * AUTHENTIFICATION : identique aux autres routes cron de l'hôte — `CRON_SECRET`
 * par en-tête uniquement, fail-closed en production.
 */
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { sendPendingEmailDigests } from "@/lib/notifications/digest";
import { sendQuotaRefreshedNotifications } from "@/lib/notifications/quota-refresh";
import {
  listVibeRecipients,
  replicateAllVibeNotificationsSet,
  replicateVibeNotifications,
} from "@/lib/notifications/replication";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";
export const maxDuration = 120;

/**
 * Cause d'échec journalisable : jamais l'e-mail ni l'identifiant du compte,
 * ni le message brut (une erreur SQL peut citer les valeurs fautives). Le
 * tick tourne aussi dans GitHub Actions, dont les journaux sont publics.
 */
function causeEchec(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    return String((error as { code: unknown }).code).slice(0, 40);
  }
  return error instanceof Error ? error.name : "inconnu";
}

async function isAuthorized(request: Request): Promise<boolean> {
  // Fail-closed dans tout environnement déployé (voir
  // `lib/security/cron-auth.ts`), preview et staging compris.
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    if (decision.reason === "missing_secret") {
      console.error(
        "[cron/notifications] CRON_SECRET manquant dans un environnement déployé — refusé"
      );
    }
    return false;
  }
  return true;
}

export async function POST(request: Request) {
  if (!(await isAuthorized(request))) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const bodyResult = await readBoundedJsonBody<{ action?: string } | null>(
    request,
    BODY_LIMITS.STANDARD_CRUD,
    { fallbackOnInvalidJson: null }
  );
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;

  if (body?.action === "quota_refreshed") {
    try {
      const summary = await sendQuotaRefreshedNotifications();
      return Response.json({
        action: "quota_refreshed",
        ...summary,
        success: true,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error(
        "[cron/notifications] échec quota_refreshed:",
        causeEchec(error)
      );
      return errorResponse("internal_error", {
        message: "L'envoi des notifications de quotas actualisés a échoué.",
      });
    }
  }

  let vibe = 0;
  const echecs: string[] = [];

  // ── Vibe ──────────────────────────────────────────────────────────────
  // Chemin prioritaire : 1 seule opération ensembliste PostgreSQL pour tous les
  // comptes, au lieu de N×5 allers-retours séquentiels. Repli automatique sur
  // la boucle bornée si la fonction SQL n'est pas encore présente.
  try {
    const setBased = await replicateAllVibeNotificationsSet();
    if (setBased === null) {
      const CHUNK_SIZE = 5;
      const destinataires = await listVibeRecipients();
      for (let i = 0; i < destinataires.length; i += CHUNK_SIZE) {
        const chunk = destinataires.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map(async (email) => {
            try {
              const count = await replicateVibeNotifications(email);
              vibe += count;
            } catch (error) {
              echecs.push(`vibe:${causeEchec(error)}`);
            }
          })
        );
      }
    } else {
      vibe = setBased.inserted;
    }
  } catch (error) {
    echecs.push(`vibe:globaux:${causeEchec(error)}`);
  }

  let digestsSent = 0;
  try {
    const digestRes = await sendPendingEmailDigests();
    digestsSent = digestRes.sent;
  } catch (error) {
    echecs.push(`digest:${causeEchec(error)}`);
  }

  // Un échec partiel ne doit pas faire échouer le tick : la réplication
  // est idempotente, donc le tick suivant reprendra ce qui manque. Mais il
  // doit être VISIBLE — c'est le journal et le compteur.
  if (echecs.length > 0) {
    console.error("[cron/notifications] échecs partiels:", echecs);
  }

  return Response.json({
    digestsSent,
    echecs: echecs.length,
    repliquees: vibe,
    success: true,
    vibe,
  });
}
