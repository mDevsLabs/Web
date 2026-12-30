import {
  getAllowedStatusTransitions,
  SUPPORT_ATTACHMENT_LIMITS,
  type SupportTicket,
  type SupportTicketStatus,
} from "../types";
import {
  type CreateSupportTicketInput,
  isTicketOwner,
  isValidSupportUuid,
  mapTicketRow,
  type SupportServiceDeps,
  type SupportTicketEmailPayload,
  supportOwnerLegacyAllowed,
} from "./mappers";

export function createSupportTicketActions(deps: SupportServiceDeps) {
  const { actor, sql } = deps;

  async function createSupportTicket(data: CreateSupportTicketInput) {
    try {
      if (!data.title?.trim() || !data.description?.trim()) {
        return {
          error: "Le titre et la description sont requis.",
          success: false as const,
        };
      }
      if (data.title.trim().length < 3 || data.title.trim().length > 120) {
        return {
          error: "Le titre doit contenir entre 3 et 120 caractères.",
          success: false as const,
        };
      }

      const validatedAttachmentIds: string[] = [];
      if (data.attachmentIds && data.attachmentIds.length > 0) {
        for (const rawId of data.attachmentIds.slice(
          0,
          SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET
        )) {
          if (!isValidSupportUuid(rawId)) {
            return {
              error: "Identifiant de pièce jointe invalide.",
              success: false as const,
            };
          }
          const cleanId = rawId.trim();
          if (!validatedAttachmentIds.includes(cleanId)) {
            validatedAttachmentIds.push(cleanId);
          }
        }
      }

      // 1. Insertion du ticket
      const result = await sql`
        INSERT INTO support_tickets (
          user_id,
          user_email,
          user_name,
          user_tier,
          title,
          description,
          category,
          project,
          priority,
          status,
          metadata
        ) VALUES (
          ${actor.id},
          ${actor.email},
          ${actor.name},
          ${actor.tier},
          ${data.title.trim()},
          ${data.description.trim()},
          ${data.category || "Autre"},
          ${data.project || "mAI Web"},
          ${data.priority || "medium"},
          'open',
          ${JSON.stringify(data.metadata || {})}::jsonb
        )
        RETURNING *
      `;

      const ticket = result[0] as SupportTicket;

      // 2. Création du premier message d'historique
      const msgRes = await sql`
        INSERT INTO support_ticket_messages (
          ticket_id,
          sender_id,
          sender_email,
          sender_name,
          sender_role,
          message,
          action_type
        ) VALUES (
          ${ticket.id},
          ${actor.id},
          ${actor.email},
          ${actor.name},
          'user',
          ${data.description.trim()},
          'created'
        )
        RETURNING id
      `;
      const createdMsgId = msgRes[0]?.id;

      // 2b. Lier les attachments pré-uploadés (si fournis) au message créé.
      // Identité canonique (AGENTS.md § 6.3) : en écriture, seul `uploader_id = actor.id`
      // est accepté par défaut ; la tolérance e-mail reste strictement gatée par
      // `CHAT_OWNER_LEGACY_MATCH=true`.
      if (validatedAttachmentIds.length > 0 && createdMsgId) {
        const allowLegacy = supportOwnerLegacyAllowed(actor);
        for (const attId of validatedAttachmentIds) {
          try {
            if (allowLegacy) {
              await sql`
                UPDATE support_ticket_attachments
                SET ticket_id = ${ticket.id}::uuid, message_id = ${createdMsgId}::uuid
                WHERE id = ${attId}::uuid
                  AND (ticket_id = ${ticket.id}::uuid OR ticket_id IS NULL)
                  AND (uploader_id = ${actor.id} OR uploader_id = ${actor.email} OR uploader_email = ${actor.email})
              `;
            } else {
              await sql`
                UPDATE support_ticket_attachments
                SET ticket_id = ${ticket.id}::uuid, message_id = ${createdMsgId}::uuid
                WHERE id = ${attId}::uuid
                  AND (ticket_id = ${ticket.id}::uuid OR ticket_id IS NULL)
                  AND uploader_id = ${actor.id}
              `;
            }
          } catch (attachErr) {
            console.warn(
              "[SUPPORT] Échec rattachement pièce jointe à la création:",
              attachErr
            );
          }
        }
      }

      // 3. Envoi du mail admin
      try {
        await deps.sendCreatedEmail?.({
          appUrl: deps.appUrl,
          ticket: {
            category: ticket.category,
            created_at: ticket.created_at,
            description: ticket.description,
            id: ticket.id,
            priority: ticket.priority,
            project: ticket.project,
            status: ticket.status,
            ticket_number: ticket.ticket_number,
            title: ticket.title,
            user_email: ticket.user_email,
            user_id: ticket.user_id,
            user_name: ticket.user_name,
            user_tier: ticket.user_tier,
          },
        });
      } catch (mailErr) {
        console.error("[SUPPORT EMAIL ERROR]", mailErr);
      }

      return {
        success: true as const,
        ticket: mapTicketRow(ticket),
      };
    } catch (error: any) {
      console.error("Erreur lors de la création du ticket:", error);
      return {
        error: "Une erreur est survenue lors de la création du ticket.",
        success: false as const,
      };
    }
  }

  async function addTicketResponse({
    ticketId,
    message,
    newStatus,
    isAiGenerated,
    attachmentIds,
  }: {
    ticketId: string;
    message: string;
    newStatus?: SupportTicketStatus;
    isAiGenerated?: boolean;
    attachmentIds?: string[];
  }) {
    try {
      if (!isValidSupportUuid(ticketId)) {
        return { error: "Ticket introuvable.", success: false as const };
      }
      const isAdmin = actor.isAdmin;
      const role = isAdmin ? "admin" : "user";

      // 1. Récupérer ticket actuel
      const ticketRows = await sql`
        SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1
      `;
      if (ticketRows.length === 0) {
        return { error: "Ticket introuvable.", success: false as const };
      }
      const ticket = ticketRows[0] as SupportTicket;
      const currentStatus = ticket.status as SupportTicketStatus;

      // Vérif sécurité : seul admin ou owner (fail-closed)
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Vous n'avez pas l'autorisation d'intervenir sur ce ticket.",
          success: false as const,
        };
      }

      const trimmedMsg = message.trim();
      const hasAttachments = !!(attachmentIds && attachmentIds.length > 0);
      if (!trimmedMsg && !newStatus && !hasAttachments) {
        return {
          error:
            "Veuillez fournir un message, un fichier ou un nouveau statut.",
          success: false as const,
        };
      }

      // 2. Validation transition statut : si terminal, seul reopened autorisé
      if (newStatus && newStatus !== currentStatus) {
        const allowed = getAllowedStatusTransitions(currentStatus);
        if (!allowed.includes(newStatus as SupportTicketStatus)) {
          return {
            error:
              currentStatus === "resolved" || currentStatus === "closed"
                ? "Ce ticket est fermé. Seule l'option 'Réouvert' est disponible."
                : `Transition de statut non autorisée : ${currentStatus} → ${newStatus}`,
            success: false as const,
          };
        }
      }

      // 3. Vérif quota fichiers et validation stricte des identifiants (fail-closed)
      const validatedAttachmentIds: string[] = [];
      if (hasAttachments) {
        for (const rawId of attachmentIds || []) {
          if (!isValidSupportUuid(rawId)) {
            return {
              error: "Identifiant de pièce jointe invalide.",
              success: false as const,
            };
          }
          const cleanId = rawId.trim();
          if (!validatedAttachmentIds.includes(cleanId)) {
            validatedAttachmentIds.push(cleanId);
          }
        }
        const countRows = await sql`
          WITH _lock AS (
            SELECT pg_advisory_xact_lock(hashtext(${`support-attach:${ticketId}:${role}`}))
          )
          SELECT COUNT(*) as cnt FROM support_ticket_attachments, _lock
          WHERE ticket_id = ${ticketId}::uuid AND uploader_role = ${role}
        `;
        const existingCount = Number.parseInt(countRows[0]?.cnt || "0", 10);
        if (
          existingCount + validatedAttachmentIds.length >
          SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET
        ) {
          return {
            error: `Limite atteinte : ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET} fichiers maximum par ${role === "admin" ? "administrateur" : "utilisateur"} pour cette conversation. Vous avez déjà ${existingCount} fichier(s).`,
            success: false as const,
          };
        }
      }

      // 4. Insérer le message si présent (ou si attachments seuls, créer message vide avec attachments)
      let newMessageId: string | null = null;
      if (trimmedMsg || hasAttachments) {
        const isAi = !!(isAdmin && isAiGenerated);
        const msgText = trimmedMsg || (hasAttachments ? "Fichiers joints" : "");
        const inserted = await sql`
          INSERT INTO support_ticket_messages (
            ticket_id,
            sender_id,
            sender_email,
            sender_name,
            sender_role,
            message,
            action_type,
            is_ai_generated
          ) VALUES (
            ${ticketId}::uuid,
            ${actor.id},
            ${actor.email},
            ${actor.name},
            ${role},
            ${msgText},
            'message',
            ${isAi}
          )
          RETURNING id
        `;
        newMessageId = inserted[0]?.id || null;

        // Lier attachments au nouveau message (seulement non rattachés ou déjà sur ce ticket).
        // Identité canonique : `uploader_id = actor.id` par défaut ; variante e-mail
        // uniquement sous `CHAT_OWNER_LEGACY_MATCH=true`.
        if (newMessageId && validatedAttachmentIds.length > 0) {
          const allowLegacy = supportOwnerLegacyAllowed(actor);
          for (const attId of validatedAttachmentIds) {
            if (allowLegacy) {
              await sql`
                WITH _lock AS (
                  SELECT pg_advisory_xact_lock(hashtext(${`support-attach:${ticketId}:${role}`}))
                ),
                cnt AS (
                  SELECT COUNT(*)::int AS total FROM support_ticket_attachments, _lock
                  WHERE ticket_id = ${ticketId}::uuid AND uploader_role = ${role}
                )
                UPDATE support_ticket_attachments
                SET message_id = ${newMessageId}::uuid, ticket_id = ${ticketId}::uuid
                WHERE id = ${attId}::uuid
                  AND (ticket_id IS NULL OR ticket_id = ${ticketId}::uuid)
                  AND (uploader_id = ${actor.id} OR uploader_id = ${actor.email} OR uploader_email = ${actor.email})
                  AND (
                    ticket_id = ${ticketId}::uuid
                    OR (SELECT total FROM cnt) < ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET}
                  )
              `;
            } else {
              await sql`
                WITH _lock AS (
                  SELECT pg_advisory_xact_lock(hashtext(${`support-attach:${ticketId}:${role}`}))
                ),
                cnt AS (
                  SELECT COUNT(*)::int AS total FROM support_ticket_attachments, _lock
                  WHERE ticket_id = ${ticketId}::uuid AND uploader_role = ${role}
                )
                UPDATE support_ticket_attachments
                SET message_id = ${newMessageId}::uuid, ticket_id = ${ticketId}::uuid
                WHERE id = ${attId}::uuid
                  AND (ticket_id IS NULL OR ticket_id = ${ticketId}::uuid)
                  AND uploader_id = ${actor.id}
                  AND (
                    ticket_id = ${ticketId}::uuid
                    OR (SELECT total FROM cnt) < ${SUPPORT_ATTACHMENT_LIMITS.MAX_FILES_PER_ROLE_PER_TICKET}
                  )
              `;
            }
          }
        }
      }

      // 5. Mettre à jour le statut si spécifié
      let statusToApply: SupportTicketStatus =
        (newStatus as SupportTicketStatus) ||
        (currentStatus as SupportTicketStatus);
      // Si admin répond sans changer statut et ticket est open → passe en in_progress
      if (!newStatus && trimmedMsg && isAdmin && currentStatus === "open") {
        statusToApply = "in_progress";
      }

      if (statusToApply !== currentStatus) {
        const isResolvedNow =
          statusToApply === "resolved" || statusToApply === "closed";
        const isReopenedNow = statusToApply === "reopened";
        const isArchivedNow = statusToApply === "archived";

        if (isReopenedNow) {
          await sql`
            UPDATE support_tickets
            SET
              status = ${statusToApply},
              updated_at = NOW(),
              resolved_at = NULL,
              is_archived = FALSE,
              archived_at = NULL
            WHERE id = ${ticketId}::uuid
          `;
        } else if (isArchivedNow) {
          await sql`
            UPDATE support_tickets
            SET
              status = 'archived',
              is_archived = TRUE,
              archived_at = NOW(),
              updated_at = NOW()
            WHERE id = ${ticketId}::uuid
          `;
        } else if (isResolvedNow) {
          await sql`
            UPDATE support_tickets
            SET
              status = ${statusToApply},
              updated_at = NOW(),
              resolved_at = NOW(),
              is_archived = FALSE
            WHERE id = ${ticketId}::uuid
          `;
        } else {
          await sql`
            UPDATE support_tickets
            SET
              status = ${statusToApply},
              updated_at = NOW(),
              is_archived = FALSE,
              archived_at = NULL
            WHERE id = ${ticketId}::uuid
          `;
        }

        // Message système status_change
        const statusLabels: Record<string, string> = {
          archived: "Archivé",
          closed: "Fermé",
          in_progress: "En cours de traitement",
          open: "Ouvert",
          reopened: "Réouvert",
          resolved: "Résolu",
          waiting_user: "En attente de l'utilisateur",
        };

        await sql`
          INSERT INTO support_ticket_messages (
            ticket_id,
            sender_id,
            sender_email,
            sender_name,
            sender_role,
            message,
            action_type
          ) VALUES (
            ${ticketId}::uuid,
            ${actor.id},
            ${actor.email},
            ${actor.name},
            'system',
            ${`Statut mis à jour : ${statusLabels[statusToApply] || statusToApply}`},
            'status_change'
          )
        `;
      } else if (trimmedMsg || hasAttachments) {
        // même si statut inchangé mais message envoyé, toucher updated_at
        await sql`UPDATE support_tickets SET updated_at = NOW() WHERE id = ${ticketId}::uuid`;
      }

      // 6. Emails
      try {
        const emailPayload: SupportTicketEmailPayload = {
          category: ticket.category,
          description: ticket.description,
          id: ticket.id,
          isAiGenerated: !!(isAdmin && isAiGenerated),
          priority: ticket.priority,
          project: ticket.project,
          status: statusToApply,
          ticket_number: ticket.ticket_number,
          title: ticket.title,
          user_email: ticket.user_email,
          user_id: ticket.user_id,
          user_name: ticket.user_name,
        };

        if (isAdmin) {
          await deps.sendUpdateEmail?.({
            appUrl: deps.appUrl,
            authorRole: "admin",
            isAiGenerated: !!isAiGenerated,
            message:
              trimmedMsg ||
              (hasAttachments
                ? "De nouveaux fichiers ont été joints à votre ticket."
                : `Le statut de votre demande est désormais : ${statusToApply}`),
            newStatus:
              statusToApply === currentStatus ? undefined : statusToApply,
            recipientEmail: ticket.user_email,
            recipientName: ticket.user_name,
            ticket: emailPayload,
          });
        } else if (deps.adminEmail) {
          await deps.sendUpdateEmail?.({
            appUrl: deps.appUrl,
            authorRole: "user",
            message:
              trimmedMsg ||
              (hasAttachments
                ? "L'utilisateur a joint de nouveaux fichiers."
                : `L'utilisateur a actualisé le statut en : ${statusToApply}`),
            newStatus:
              statusToApply === currentStatus ? undefined : statusToApply,
            recipientEmail: deps.adminEmail,
            recipientName: "mAI",
            ticket: emailPayload,
          });
        } else {
          // Fail-safe : sans boîte d'administration configurée (ni
          // `SUPPORT_ADMIN_EMAIL` ni allowlist), la copie est sautée.
          console.warn(
            "[SUPPORT] Aucune adresse d'administration configurée : notification utilisateur sautée."
          );
        }
      } catch (err) {
        console.error("[SUPPORT NOTIFICATION EMAIL ERROR]", err);
      }

      return { messageId: newMessageId, success: true as const };
    } catch (error: any) {
      console.error("Erreur lors de l'ajout de la réponse:", error);
      return {
        error: "Une erreur est survenue lors de l'envoi de la réponse.",
        success: false as const,
      };
    }
  }

  async function updateTicketTitle({
    ticketId,
    newTitle,
  }: {
    ticketId: string;
    newTitle: string;
  }) {
    try {
      if (!isValidSupportUuid(ticketId)) {
        return { error: "Ticket introuvable.", success: false as const };
      }
      const trimmed = newTitle.trim();
      if (trimmed.length < 3 || trimmed.length > 120) {
        return {
          error: "Le titre doit contenir entre 3 et 120 caractères.",
          success: false as const,
        };
      }
      const rows =
        await sql`SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (rows.length === 0)
        return { error: "Ticket introuvable.", success: false as const };
      const ticket = rows[0];
      const isAdmin = actor.isAdmin;
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Non autorisé à renommer ce ticket.",
          success: false as const,
        };
      }
      if (ticket.title === trimmed) return { success: true as const };

      await sql`UPDATE support_tickets SET title = ${trimmed}, updated_at = NOW() WHERE id = ${ticketId}::uuid`;
      await sql`
        INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_email, sender_name, sender_role, message, action_type)
        VALUES (${ticketId}::uuid, ${actor.id}, ${actor.email}, ${actor.name}, ${isAdmin ? "admin" : "user"}, ${`Titre renommé : "${trimmed}"`}, 'title_change')
      `;
      return { success: true as const };
    } catch (error: any) {
      console.error("Erreur rename ticket:", error);
      return {
        error: "Impossible de renommer le ticket.",
        success: false as const,
      };
    }
  }

  async function archiveTicket({
    ticketId,
    archive,
  }: {
    ticketId: string;
    archive: boolean;
  }) {
    try {
      if (!isValidSupportUuid(ticketId)) {
        return { error: "Ticket introuvable.", success: false as const };
      }
      const rows =
        await sql`SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (rows.length === 0)
        return { error: "Ticket introuvable.", success: false as const };
      const ticket = rows[0];
      const isAdmin = actor.isAdmin;
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Non autorisé à archiver ce ticket.",
          success: false as const,
        };
      }

      if (archive) {
        await sql`
          UPDATE support_tickets
          SET status='archived', is_archived=TRUE, archived_at=NOW(), updated_at=NOW()
          WHERE id = ${ticketId}::uuid
        `;
        await sql`
          INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_email, sender_name, sender_role, message, action_type)
          VALUES (${ticketId}::uuid, ${actor.id}, ${actor.email}, ${actor.name}, ${isAdmin ? "admin" : "user"}, 'Ticket archivé', 'archived')
        `;
      } else {
        await sql`
          UPDATE support_tickets
          SET status='open', is_archived=FALSE, archived_at=NULL, updated_at=NOW()
          WHERE id = ${ticketId}::uuid
        `;
        await sql`
          INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_email, sender_name, sender_role, message, action_type)
          VALUES (${ticketId}::uuid, ${actor.id}, ${actor.email}, ${actor.name}, ${isAdmin ? "admin" : "user"}, 'Ticket désarchivé', 'unarchived')
        `;
      }
      return { success: true as const };
    } catch (error: any) {
      console.error("Erreur archive ticket:", error);
      return {
        error: "Impossible d'archiver le ticket.",
        success: false as const,
      };
    }
  }

  async function deleteTicket({ ticketId }: { ticketId: string }) {
    try {
      if (!isValidSupportUuid(ticketId)) {
        return { error: "Ticket introuvable.", success: false as const };
      }
      const rows =
        await sql`SELECT * FROM support_tickets WHERE id = ${ticketId}::uuid LIMIT 1`;
      if (rows.length === 0)
        return { error: "Ticket introuvable.", success: false as const };
      const ticket = rows[0];
      const isAdmin = actor.isAdmin;
      if (!isAdmin && !isTicketOwner(ticket, actor)) {
        return {
          error: "Non autorisé à supprimer ce ticket.",
          success: false as const,
        };
      }

      // Récupérer les clés Z1 et inscrire une tombstone durable avant suppression
      // (C-16 : le DELETE CASCADE fait disparaître les lignes de pièces jointes,
      // l'outbox garantit la suppression idempotente des objets par le cron).
      const attRows =
        await sql`SELECT file_key, file_url FROM support_ticket_attachments WHERE ticket_id = ${ticketId}::uuid`;
      const targets = attRows
        .map((r: any) => ({
          fileKey: String(r.file_key || r.file_url || ""),
          fileUrl: r.file_url ? String(r.file_url) : "",
        }))
        .filter((t) => Boolean(t.fileKey));
      const fileKeys = targets.map((t) => t.fileKey);

      for (const t of targets) {
        await sql`
          INSERT INTO support_storage_tombstones (file_key, file_url, source_ticket_id)
          VALUES (${t.fileKey}, ${t.fileUrl || null}, ${ticketId}::uuid)
          ON CONFLICT (file_key) DO NOTHING
        `;
      }

      await sql`DELETE FROM support_tickets WHERE id = ${ticketId}::uuid`;

      if (deps.deleteStorageObject && targets.length > 0) {
        for (const t of targets) {
          try {
            const removed = await deps.deleteStorageObject({
              fileKey: t.fileKey,
              fileUrl: t.fileUrl || undefined,
            });
            if (removed) {
              await sql`
                DELETE FROM support_storage_tombstones
                WHERE file_key = ${t.fileKey}
              `;
            }
          } catch (deleteError) {
            console.error(
              "Suppression immédiate objet support échouée (reprise cron):",
              deleteError
            );
          }
        }
      }

      return { purgedFileKeys: fileKeys, success: true as const };
    } catch (error: any) {
      console.error("Erreur de suppression du ticket :", error);
      return {
        error: "Impossible de supprimer le ticket.",
        success: false as const,
      };
    }
  }

  return {
    addTicketResponse,
    archiveTicket,
    createSupportTicket,
    deleteTicket,
    updateTicketTitle,
  };
}
