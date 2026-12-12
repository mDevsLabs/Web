-- Migration 0113: unicité insensible à la casse des identités de compte.
--
-- `users.email` et `users.username` servaient d'identité de connexion et de
-- propriétaire polymorphe, sans contrainte en base. Une adresse libérée puis
-- réattribuée rouvrait donc conversations, projets, fichiers et quotas de
-- l'ancien titulaire ; et une course entre deux inscriptions pouvait créer
-- deux comptes avec la même adresse.
--
-- L'index est la seule autorité : le contrôle applicatif préalable n'est qu'un
-- confort. En présence de doublons historiques, l'index est refusé avec un
-- NOTICE plutôt que de faire échouer le déploiement (dédupliquer reviendrait
-- à choisir arbitrairement un titulaire) — `scripts/check-db-schema.mjs`
-- signale alors l'index manquant.
--
-- Idempotente : `IF NOT EXISTS` et exceptions tolérées.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'users')) IS NULL THEN
    RAISE NOTICE 'users absente : index d''unicité ignorés';
    RETURN;
  END IF;

  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_email_lower"
      ON "users" (lower(email));
  EXCEPTION
    WHEN unique_violation THEN
      RAISE NOTICE 'uq_users_email_lower non créé : adresses e-mail dupliquées';
    WHEN duplicate_table THEN NULL;
    WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_username_lower"
      ON "users" (lower(username));
  EXCEPTION
    WHEN unique_violation THEN
      RAISE NOTICE 'uq_users_username_lower non créé : pseudonymes dupliqués';
    WHEN duplicate_table THEN NULL;
    WHEN duplicate_object THEN NULL;
  END;
END $$;
