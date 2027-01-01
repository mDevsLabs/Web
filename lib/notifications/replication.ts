import "server-only";

/**
 * ============================================================================
 * RÉPLICATION DES NOTIFICATIONS (lib/notifications/replication.ts)
 * ============================================================================
 *
 * POURQUOI UN TICK
 *
 * La table `Notification` de l'hôte est l'unique source de vérité de l'état
 * lu/non lu (migration 0063). Les notifications Vibe y sont donc
 * RÉPLIQUÉES — mais pas par la Cloche, qui ne fait QUE lire.
 *
 * La réplication est faite par un TICK, pas par le navigateur : une page
 * ouverte ne garantit rien, et un événement reçu pendant que l'application
 * était fermée doit exister au réveil. Le tick est idempotent — un rejeu ne
 * duplique rien — donc le retard de cinq minutes du tick est le seul
 * coût, et il est celui qu'ont déjà les notifications planifiées de mAI.
 *
 * ── Ce que ce module NE FAIT PAS ──────────────────────────────────────────
 *
 * Il n'écrit JAMAIS dans les tables de Vibe. Vibe appartient au backend Val
 * Town (qui fait du DDL à la volée) : la politique de l'hôte est « lecture
 * seule sur les tables d'autrui ». Ce module LIT la source et ÉCRIT dans la
 * table de l'hôte, rien d'autre.
 *
 * ── Le problème d'identité ────────────────────────────────────────────────
 *
 * L'hôte identifie un compte par une chaîne (`users.id` de l'hôte, ou son
 * email). Vibe identifie un compte par un ENTIER (`users.id` de Vibe). Les
 * deux identifiants n'ont AUCUN rapport : on ne peut pas dériver l'un de
 * l'autre.
 *
 * Le pont est donc l'EMAIL, qui est le même dans les deux bases. C'est la
 * seule clé commune, et c'est pourquoi le tick résout l'identité Vibe par
 * email plutôt que par identifiant.
 */

import * as connection from "@/lib/db/queries/connection";
import {
  listHostEmailsWithUnreadNotifications,
  listUnreadReplicatedSourceIds,
  markReplicatedNotificationsRead,
  type replicateNotification,
  replicateNotificationsBatch,
} from "@/lib/db/queries/notifications";
import { resolveUserIdByEmail } from "@/lib/db/users";
import type { NotificationType } from "@/lib/notifications/types";
import { vibeSql } from "@/lib/vibe/server/db";
import { isoDeep } from "@/lib/vibe/server/shape";

export const VIBE_REPLICATION_ACCOUNT_LIMIT = 100;
export const VIBE_REPLICATION_RECIPIENT_LIMIT = 500;

function replicationErrorCause(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    return String((error as { code: unknown }).code).slice(0, 40);
  }
  return error instanceof Error ? error.name : "inconnu";
}

// ─────────────────────────────────────────────
// Vibe
// ─────────────────────────────────────────────

/**
 * Les types Vibe vers les types de la table unique.
 *
 * Vibe a ses propres noms (`like`, `dm`, `mention`…) ; la table de l'hôte a
 * des types contraints par la base. Un type Vibe inconnu ne doit pas être
 * inventé : il est ignoré, pas recopié tel quel.
 */
const VIBE_TYPE_MAP: Record<string, NotificationType> = {
  ai_digest: "vibe_ai_digest",
  // Un livre partagé ou transféré : c'est une notification sociale, elle
  // entre donc dans le groupe des événements Vibe.
  book_join: "vibe_system",
  dm: "vibe_dm",
  follow: "vibe_follow",
  follow_accept: "vibe_follow",
  follow_request: "vibe_follow",
  like: "vibe_like",
  mai_system: "vibe_system",
  mention: "vibe_mention",
  post: "vibe_system",
  quote: "vibe_quote",
  reaction: "vibe_like",
  reply: "vibe_reply",
  repost: "vibe_repost",
};

/** Titre lisible d'une notification Vibe, à partir de son message. */
function vibeTitle(type: string, message: string | null): string {
  const texte = (message ?? "").trim();
  if (texte) {
    return texte.length > 120 ? `${texte.slice(0, 117)}…` : texte;
  }
  switch (type) {
    case "like":
    case "reaction":
      return "Quelqu'un a aimé votre publication";
    case "repost":
      return "Quelqu'un a repartagé votre publication";
    case "reply":
      return "Nouvelle réponse à votre publication";
    case "mention":
      return "Vous avez été mentionné";
    case "quote":
      return "Votre publication a été citée";
    case "follow":
    case "follow_request":
    case "follow_accept":
      return "Un nouveau compte vous suit";
    case "dm":
      return "Nouveau message privé";
    default:
      return "Activité sur Vibe";
  }
}

/**
 * Lien de navigation vers l'événement Vibe.
 *
 * Le chemin passe par `toVibePath` côté client : ici on ne construit que le
 * fragment applicatif, et c'est l'interface qui l'assemble.
 */
function vibeLink(row: any): string | null {
  if (row.post_id) {
    return `/vibe/post/${row.post_id}`;
  }
  if (row.actor_username) {
    return `/vibe/u/${row.actor_username}`;
  }
  if (row.type === "dm") {
    return "/vibe/messages";
  }
  return "/vibe/notifications";
}

type InsertedNotificationPushItem = {
  body?: string | null;
  id?: string;
  link?: string | null;
  title?: string;
  userId?: string;
};

function dispatchWebPushForInserted(rows: unknown): void {
  if (!Array.isArray(rows) || rows.length === 0) {
    return;
  }
  const items = rows as InsertedNotificationPushItem[];
  import("@/lib/notifications/push")
    .then(async ({ isWebPushConfigured, sendWebPushToUser }) => {
      if (!isWebPushConfigured()) {
        return;
      }
      await Promise.all(
        items.slice(0, 20).map((item) =>
          item.userId && item.title
            ? sendWebPushToUser({
                body: item.body ?? null,
                link: item.link ?? null,
                title: item.title,
                userId: item.userId,
              })
            : Promise.resolve()
        )
      );
    })
    .catch(() => undefined);
}

/**
 * Exécute la réplication ensembliste Vibe → `Notification` en UNE seule requête
 * PostgreSQL (`replicate_vibe_notifications_set`), couvrant l'insertion
 * idempotente ET la propagation de l'état lu.
 * Retourne `null` si la fonction SQL n'est pas disponible (repli JS).
 */
async function tryRunSetBasedReplication(
  email: string | null,
  limit: number
): Promise<{ inserted: number; markedRead: number } | null> {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (!(hasDbUrl && typeof connection.getHttpSql === "function")) {
    return null;
  }
  try {
    const httpSql = connection.getHttpSql();
    const rows = (await httpSql.query(
      "SELECT inserted_count, marked_read_count, inserted_rows FROM replicate_vibe_notifications_set($1::text, $2::int)",
      [email, limit]
    )) as Array<{
      inserted_count?: number | string;
      inserted_rows?: unknown;
      marked_read_count?: number | string;
    }>;
    const row = rows[0];
    if (!row || row.inserted_count === undefined) {
      return null;
    }
    const inserted = Number(row.inserted_count ?? 0);
    const markedRead = Number(row.marked_read_count ?? 0);
    if (inserted > 0) {
      dispatchWebPushForInserted(row.inserted_rows);
    }
    return { inserted, markedRead };
  } catch (error) {
    const code = String(
      (error as { code?: unknown; cause?: { code?: unknown } })?.code ??
        (error as { cause?: { code?: unknown } })?.cause?.code ??
        ""
    );
    if (code && code !== "42883" && code !== "42P01") {
      console.warn(
        "[notifications] Repli JS pour replicate_vibe_notifications_set:",
        replicationErrorCause(error)
      );
    }
    return null;
  }
}

/**
 * Réplication globale en 1 requête SQL pour tous les utilisateurs (CRON).
 * Retourne `null` si la fonction SQL n'existe pas encore.
 */
export async function replicateAllVibeNotificationsSet(
  limit = 5000
): Promise<{ inserted: number; markedRead: number } | null> {
  return tryRunSetBasedReplication(null, limit);
}

/**
 * Réplique les notifications Vibe non lues d'un compte.
 *
 * `email` est la clé commune entre les deux bases : c'est par elle qu'on
 * retrouve le compte de l'hôte. Un compte sans email ne peut pas être
 * répliqué — il est ignoré, et l'incident est journalisé.
 */
export async function replicateVibeNotifications(
  email: string
): Promise<number> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) {
    return 0;
  }

  // Chemin rapide 1 aller-retour SQL via la fonction ensembliste PostgreSQL.
  const setBased = await tryRunSetBasedReplication(
    normalized,
    VIBE_REPLICATION_ACCOUNT_LIMIT
  );
  if (setBased !== null) {
    return setBased.inserted;
  }

  const sql = vibeSql();
  if (!sql) {
    return 0;
  }

  // L'identifiant de l'HÔTE, résolu depuis l'email.
  //
  // C'est la pièce qui rend la réplication correcte : la table `Notification`
  // est indexée sur le `userId` que produit la session (`user.id ||
  // user.email`), pas sur l'email. Écrire l'email ici mettrait la
  // notification dans une ligne que la cloche ne lira jamais.
  const userId = await resolveUserIdByEmail(normalized);
  if (!userId) {
    return 0;
  }

  // La jointure se fait par EMAIL, pas par identifiant.
  //
  // `notifications.recipient_id` référence `users.id`, dont le type réel
  // varie selon la base (bigint, uuid ou texte). Comparer un identifiant
  // texte à un identifiant d'un type inconnu demanderait un CAST, et le
  // cast échoue en 42883 sur une base où le type ne correspond pas. En
  // joignant sur `users.email`, la comparaison se fait dans le seul type
  // qui existe partout : du texte.
  let notifications: any[] = [];
  try {
    notifications = await sql`
      SELECT n.id, n.type, n.message, n.post_id, n.created_at,
             u.username as actor_username,
             COALESCE(u.avatar_url, pr.avatar_url) as actor_avatar_url
      FROM notifications n
      JOIN users destinataire ON destinataire.id = n.recipient_id
      LEFT JOIN users u ON u.id = n.actor_id
      LEFT JOIN profiles pr ON pr.user_id = u.id
      WHERE LOWER(destinataire.email) = ${normalized}
        AND NOT n.is_read
      ORDER BY n.created_at DESC
      LIMIT ${VIBE_REPLICATION_ACCOUNT_LIMIT}
    `;
  } catch (error) {
    console.error(
      JSON.stringify({
        cause: replicationErrorCause(error),
        event: "notifications_replication_query_failed",
        operation: "read_vibe_unread",
      })
    );
    throw error;
  }

  if (
    Array.isArray(notifications) &&
    notifications.length >= VIBE_REPLICATION_ACCOUNT_LIMIT
  ) {
    console.warn(
      JSON.stringify({
        cap: VIBE_REPLICATION_ACCOUNT_LIMIT,
        count: notifications.length,
        event: "notifications_replication_cap_reached",
        scope: "account",
      })
    );
  }

  let replicatedCount = 0;
  if (Array.isArray(notifications) && notifications.length > 0) {
    const itemsToReplicate: Parameters<typeof replicateNotification>[0][] = [];
    for (const row of notifications) {
      const type = VIBE_TYPE_MAP[String(row.type ?? "")];
      if (!type) {
        continue;
      }
      itemsToReplicate.push({
        body: row.message ?? null,
        createdAt: row.created_at ? new Date(row.created_at) : new Date(),
        link: vibeLink(row),
        origin: "vibe",
        sourceId: String(row.id),
        sourceMeta: isoDeep({
          actor_avatar_url: row.actor_avatar_url ?? null,
          actor_username: row.actor_username ?? null,
          post_id: row.post_id ?? null,
          type: String(row.type ?? ""),
        }) as Record<string, unknown>,
        title: vibeTitle(String(row.type ?? ""), row.message),
        type,
        userId,
      });
    }

    replicatedCount = await replicateNotificationsBatch(itemsToReplicate);
  }

  // Convergence bidirectionnelle en lecture seule sur Vibe : si des
  // notifications Vibe encore marquées non lues sur l'hôte ont depuis été
  // lues dans Vibe, on met à jour `Notification` côté hôte (jamais d'écriture
  // SQL vers Vibe).
  try {
    const hostUnreadSourceIds = await listUnreadReplicatedSourceIds({
      origin: "vibe",
      userId,
    });
    if (hostUnreadSourceIds.length > 0) {
      const readInVibe = (await sql`
        SELECT n.id::text AS id
        FROM notifications n
        JOIN users destinataire ON destinataire.id = n.recipient_id
        WHERE LOWER(destinataire.email) = ${normalized}
          AND n.id::text = ANY(${hostUnreadSourceIds}::text[])
          AND n.is_read = TRUE
      `) as unknown as Array<{ id?: unknown }>;
      const sourceIdsToMarkRead = Array.isArray(readInVibe)
        ? readInVibe
            .map((r) => String(r.id ?? "").trim())
            .filter((id) => id.length > 0)
        : [];
      if (sourceIdsToMarkRead.length > 0) {
        await markReplicatedNotificationsRead({
          origin: "vibe",
          sourceIds: sourceIdsToMarkRead,
          userId,
        });
      }
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        cause: replicationErrorCause(error),
        event: "notifications_replication_query_failed",
        operation: "sync_vibe_read_state",
      })
    );
    throw error;
  }

  return replicatedCount;
}

/**
 * Liste des COMPTES Vibe à synchroniser : comptes ayant au moins une
 * notification non lue sur Vibe OU au moins une notification Vibe encore
 * marquée non lue sur la table hôte (pour propager les lectures Vibe -> mAI).
 */
export async function listVibeRecipients(): Promise<string[]> {
  const sql = vibeSql();
  if (!sql) {
    return [];
  }
  const emails = new Set<string>();
  try {
    const rows = await sql`
      SELECT DISTINCT u.email
      FROM notifications n
      JOIN users u ON u.id = n.recipient_id
      WHERE NOT n.is_read
      LIMIT ${VIBE_REPLICATION_RECIPIENT_LIMIT}
    `;
    if (
      Array.isArray(rows) &&
      rows.length >= VIBE_REPLICATION_RECIPIENT_LIMIT
    ) {
      console.warn(
        JSON.stringify({
          cap: VIBE_REPLICATION_RECIPIENT_LIMIT,
          count: rows.length,
          event: "notifications_replication_cap_reached",
          scope: "vibe_recipients",
        })
      );
    }
    for (const row of rows as Array<{ email?: unknown }>) {
      const e = String(row.email ?? "")
        .trim()
        .toLowerCase();
      if (e.length > 0) emails.add(e);
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        cause: replicationErrorCause(error),
        event: "notifications_replication_query_failed",
        operation: "list_vibe_recipients",
      })
    );
    throw error;
  }

  try {
    const hostUnreadEmails = await listHostEmailsWithUnreadNotifications(
      "vibe",
      VIBE_REPLICATION_RECIPIENT_LIMIT
    );
    if (hostUnreadEmails.length >= VIBE_REPLICATION_RECIPIENT_LIMIT) {
      console.warn(
        JSON.stringify({
          cap: VIBE_REPLICATION_RECIPIENT_LIMIT,
          count: hostUnreadEmails.length,
          event: "notifications_replication_cap_reached",
          scope: "host_unread_vibe_recipients",
        })
      );
    }
    for (const e of hostUnreadEmails) {
      emails.add(e);
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        cause: replicationErrorCause(error),
        event: "notifications_replication_query_failed",
        operation: "list_host_unread_vibe_recipients",
      })
    );
    throw error;
  }

  return [...emails];
}
