import "server-only";

import { desc, eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { mayAuditEvent } from "@/lib/db/schema";

/**
 * Journal d'audit dédié à May, branché sur l'audit unifié (`lib/tools-platform/audit.ts`).
 *
 * Ne journalise jamais de secrets, de jetons ni de contenus bruts de messages
 * privés : uniquement l'action, l'état, le run d'origine et des métadonnées
 * minimales non sensibles.
 */

export type MayAuditAction =
  | "may_reaction"
  | "user_reaction"
  | "approval_requested"
  | "approval_decided"
  | "approval_expired"
  | "interest_added"
  | "interest_deleted"
  | "interest_inferred"
  | "interest_suppressed"
  | "briefing_generated"
  | "catchup_briefing_generated"
  | "daily_briefing_generated"
  | "document_saved"
  | "memory_created"
  | "onboarding_completed"
  | "settings_updated"
  | "urgent_push_dispatched"
  | "plugin_review_completed"
  | "plugin_action_proposed"
  | "background_task_started"
  | "background_task_scheduled"
  | "background_task_cancelled"
  | "quota_exhausted"
  | "quota_exhausted_stop"
  | "lifecycle_frozen"
  | "lifecycle_unfrozen"
  | "lifecycle_purged"
  | "may_frozen_on_downgrade"
  | "may_unfrozen_on_upgrade"
  | "may_purged_grace_expired"
  | "may_reset_by_user"
  | "may_export"
  | "may_export_generated"
  | "may_reset"
  | "device_registered"
  | "device_revoked"
  | "computer_session_queued"
  | "computer_session_started"
  | "computer_session_stopped"
  | "computer_session_cancelled"
  | "computer_browser_open"
  | "computer_browser_action"
  | "computer_browser_data_cleared"
  | "computer_browser_download"
  | "computer_terminal_exec"
  | "computer_file_upload"
  | "computer_file_download"
  | "computer_file_write"
  | "computer_file_delete"
  | "computer_file_sent_to_thread"
  | "computer_file_expired"
  | "computer_workspace_erased"
  | "computer_workspace_evicted"
  | "computer_downgrade_purged"
  | "computer_security_block"
  | "computer_abuse_detected"
  | "computer_incident_opened"
  | "computer_incident_resolved"
  | "computer_control_taken"
  | "computer_control_released"
  | "computer_user_input"
  | "computer_user_terminal_exec";

export async function recordMayAuditEvent(params: {
  action: MayAuditAction;
  detail?: Record<string, unknown>;
  runId?: string | null;
  status?: "completed" | "denied" | "failed" | "pending";
  userId: string;
}): Promise<void> {
  try {
    const db = await dbReady();
    await db.insert(mayAuditEvent).values({
      action: params.action,
      detail: params.detail ?? {},
      runId: params.runId ?? null,
      status: params.status ?? "completed",
      userId: params.userId,
    });
  } catch (error) {
    console.warn(
      "[may-audit] écriture audit ignorée :",
      error instanceof Error ? error.name : "unknown"
    );
  }
}

export async function listMayAuditEvents(params: {
  limit?: number;
  userId: string;
}) {
  const db = await dbReady();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
  return db
    .select()
    .from(mayAuditEvent)
    .where(eq(mayAuditEvent.userId, params.userId))
    .orderBy(desc(mayAuditEvent.createdAt))
    .limit(limit);
}
