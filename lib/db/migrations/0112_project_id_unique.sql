-- Migration 0112: identifiant de projet unique.
--
-- `projects.ts` générait `proj-<base36 aléatoire>` avec `Math.random()` : deux
-- créations pouvaient produire le même identifiant, et la valeur était
-- prévisible. La génération passe à `crypto.randomUUID()` ; cet index rend la
-- garantie structurelle plutôt que conventionnelle.
--
-- La table est créée hors Drizzle (backend historique) : la migration ne fait
-- rien si elle est absente. En présence de doublons historiques, l'index est
-- refusé avec un NOTICE sans faire échouer le déploiement — dédupliquer
-- reviendrait à supprimer des projets.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mprojects_projects')) IS NULL THEN
    RAISE NOTICE 'mprojects_projects absente : aucune contrainte à ajouter';
    RETURN;
  END IF;

  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS "uq_mprojects_projects_project_id"
      ON "mprojects_projects" ("project_id");
  EXCEPTION
    WHEN unique_violation THEN
      RAISE NOTICE 'project_id dupliqués : index unique non créé';
    WHEN duplicate_table THEN NULL;
    WHEN duplicate_object THEN NULL;
  END;
END $$;
