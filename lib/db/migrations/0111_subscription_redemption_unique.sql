-- Migration 0109: rachats de codes d'abonnement — unicité et journal.
--
-- `UNIQUE(code_id, user_id)` est la pièce qui départage deux requêtes
-- concurrentes du même compte : le rachat est désormais INSÉRÉ d'abord, et un
-- `RETURNING` vide signifie « déjà utilisé » — le compteur d'utilisation n'est
-- incrémenté qu'ensuite. Sans cette contrainte, un compte pouvait consommer
-- deux usages du même code avec deux requêtes simultanées.
--
-- `code_label` journalise les codes d'environnement (tolérance transitoire) :
-- leur rachat n'a pas de `code_id`, mais il reste borné à un par compte par
-- l'index unique partiel et il est enfin traçable.
--
-- Idempotente: sûre à rejouer sur une base déjà migrée. La table peut ne pas
-- exister (elle est créée par `scripts/admin-codes.ts`) : la migration se
-- contente alors de ne rien faire.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'subscription_code_redemptions')) IS NULL THEN
    RAISE NOTICE 'subscription_code_redemptions absente : aucune contrainte à ajouter';
    RETURN;
  END IF;

  BEGIN
    ALTER TABLE "subscription_code_redemptions"
      ADD CONSTRAINT "uq_user_code" UNIQUE ("code_id", "user_id");
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN duplicate_table THEN NULL;
  END;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'subscription_code_redemptions')) IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE "subscription_code_redemptions"
    ADD COLUMN IF NOT EXISTS "code_label" varchar(50);
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'subscription_code_redemptions')) IS NULL THEN
    RETURN;
  END IF;

  CREATE UNIQUE INDEX IF NOT EXISTS "uq_redemption_code_label_user"
    ON "subscription_code_redemptions" ("code_label", "user_id")
    WHERE "code_id" IS NULL AND "code_label" IS NOT NULL;
END $$;
