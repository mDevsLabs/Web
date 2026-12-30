-- Migration 0160: Collaboration avancée sur les Projets (rôle d'invitation)
-- et notifications dédiées pour les tâches planifiées (succès/échecs mAI & May)
-- et les invitations directes de projet.
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
ALTER TABLE "ProjectInvite"
  ADD COLUMN IF NOT EXISTS "role" varchar(20) DEFAULT 'editor' NOT NULL;

--> statement-breakpoint
ALTER TABLE "user_notification_prefs"
  ADD COLUMN IF NOT EXISTS "planningTaskFailed" boolean DEFAULT true NOT NULL;

--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE c.conname = 'Notification_type_check'
      AND t.relname = 'Notification'
      AND n.nspname = current_schema()
  ) THEN
    ALTER TABLE "Notification" DROP CONSTRAINT "Notification_type_check";
  END IF;

  ALTER TABLE "Notification" ADD CONSTRAINT "Notification_type_check"
    CHECK ("type" IN (
      'ai_response', 'project_created', 'mcp_created', 'mcp_access_request',
      'news', 'planning_task_completed', 'planning_task_failed',
      'project_member_joined', 'project_invited', 'quota_warning',
      'agent_run_finished', 'agent_run_failed', 'agent_approval_required',
      'agent_user_input_required',
      'vibe_like', 'vibe_repost', 'vibe_reply', 'vibe_mention', 'vibe_quote',
      'vibe_follow', 'vibe_dm', 'vibe_ai_digest', 'vibe_system',
      'wakies_reply',
      'quizzly_reminder', 'quizzly_league', 'quizzly_gift', 'quizzly_streak',
      'may_urgent_alert', 'may_approval_required', 'may_security_notice',
      'may_catchup', 'may_task_completed', 'may_task_failed'
    ));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
