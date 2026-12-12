-- Migration 0106: ne plus dépendre du secret en clair pour identifier une clé.
--
-- `mprojects_api_keys.api_key` contenait le secret complet et servait à la fois
-- d'authentifiant et d'identifiant d'affichage. Les nouvelles lignes n'y
-- stockent plus que l'empreinte SHA-256 ; `key_prefix` et `key_last4` portent
-- la partie publique (`mai-plus-ABCDE…wxyz`), suffisante pour lister, révoquer
-- et journaliser sans jamais relire le secret.
--
-- Les lignes historiques (secret en clair) sont conservées telles quelles pour
-- ne pas casser les clés en circulation ; le code les convertit en empreinte
-- à leur première utilisation réussie. La colonne est volontairement `text`
-- sans contrainte de format : elle accueille l'empreinte (64 hexadécimaux) ou
-- l'ancien secret jusqu'à migration.
--
-- Idempotente: sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'mprojects_api_keys')) IS NOT NULL THEN
    ALTER TABLE "mprojects_api_keys" ADD COLUMN IF NOT EXISTS "key_prefix" text;
    ALTER TABLE "mprojects_api_keys" ADD COLUMN IF NOT EXISTS "key_last4" text;
    CREATE INDEX IF NOT EXISTS "mprojects_api_keys_key_prefix_idx" ON "mprojects_api_keys" ("key_prefix");

    -- Backfill des lignes historiques dont le secret est encore en clair. Aucune
    -- empreinte n'est calculée ici (pgcrypto n'est pas garanti) : seule la partie
    -- publique est dérivée, et uniquement pour les formats `mai-<tier>-XXXXX-…`.
    UPDATE "mprojects_api_keys"
    SET
      "key_prefix" = substring("api_key" from '^(mai-(?:free|plus|pro|max)-[A-Za-z0-9]{5})'),
      "key_last4" = right("api_key", 4)
    WHERE "key_prefix" IS NULL
      AND "api_key" ~ '^mai-(free|plus|pro|max)-[A-Za-z0-9]{5}-'
      AND "api_key" !~ '^[a-f0-9]{64}$';
  END IF;
END $$;
