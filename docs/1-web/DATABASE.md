# Schéma de données & Migrations — mAI Web

Ce document détaille la politique de schéma, l'organisation des requêtes et les
règles impératives de gestion des migrations de mAI Web.

---

## 1. Organisation

- **ORM** : **Drizzle ORM** (`drizzle.config.ts`).
- **Définition du schéma** : point d'entrée central `lib/db/schema.ts` (regroupant
  les domaines dans `lib/db/schema/`).
- **Requêtes** : `lib/db/queries.ts` et `lib/db/queries/`.
- **Migrations** : `lib/db/migrations/` et `lib/db/migrations/meta/_journal.json`.

---

## 2. Règles absolues de migration

### A. Idempotence obligatoire

Chaque instruction SQL dans les fichiers de migration
(`lib/db/migrations/NNNN_nom.sql`) doit être rejouable sans erreur :

- `CREATE TABLE IF NOT EXISTS`
- `ALTER TABLE "X" ADD COLUMN IF NOT EXISTS "y"`
- `CREATE INDEX IF NOT EXISTS`
- `DO $$ BEGIN ... EXCEPTION WHEN duplicate_object THEN NULL; END $$;`

### B. Le journal de migration Drizzle (`_journal.json`)

Drizzle suit l'historique des migrations via `lib/db/migrations/meta/_journal.json`.

> [!CAUTION]
> Un fichier `.sql` ajouté sans son entrée correspondante dans `_journal.json`
> est ignoré silencieusement. Inversement, une entrée sans fichier `.sql` fait
> échouer la migration. **Le `.sql` et `_journal.json` doivent toujours être
> inclus dans le même commit**, avec un horodatage `when` strictement croissant.

### C. Zéro DDL au runtime

Les fonctions de réparation dynamique au runtime (`ensureTableTypes`,
`ensureColumnDefaults` dans `lib/db/queries.ts`) sont désactivées par défaut
(`DB_RUNTIME_DDL_REPAIR=false`).

- Il est interdit d'altérer la structure des tables à la volée pendant les
  requêtes utilisateur.
- Toute nouvelle colonne ajoutée au schéma exige une migration additive
  préalable.
- La garde `scripts/check-db-schema.mjs` vérifie la présence effective des
  tables et colonnes attendues.
- Aucune instruction destructive (`DROP TABLE`, `DROP COLUMN`) n'est autorisée :
  les migrations sont additives uniquement.

---

## 3. Modules de requêtes dédiés

- **Générations d'images & audio** : `lib/db/queries/generations.ts`
  (`mprojects_image_generations`, `mprojects_speech_generations`, quotas journaliers).
- **Stockage Cloud & Fichiers** : `lib/db/queries/storage.ts`
  (`cloud_storage_usage`, `cloud_files`, quotas par forfait, transactions atomiques).
- **Authentification & OTP** : `lib/auth/verification.ts` et `lib/auth/server-auth.ts`
  (`verification_codes`, `token_blacklist`).
- **Moteur d'affichage d'usage en %** : `lib/plans/usage-engine.ts`
  (l'application serveur des quotas repose exclusivement sur `weekly_usage.tokens_used`
  et `TIER_LIMITS.*.chatWeeklyTokens`, réinitialisés chaque lundi à 00:00 UTC).

---

## 4. Commandes de gestion

```bash
# Générer une nouvelle migration à partir des changements de schéma
pnpm db:generate

# Vérifier la cohérence des migrations (avec URL factice)
pnpm db:check

# Exécuter les migrations (sur demande explicite uniquement)
pnpm db:migrate

# Ouvrir l'explorateur visuel Drizzle Studio
pnpm db:studio
```
