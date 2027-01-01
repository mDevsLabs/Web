-- Migration 0163 : réassigne les anciens identifiants de plugins publics/locaux
-- fusionnés vers leurs identifiants canoniques.
--
-- Additive et idempotente : conserve un plugin activé si au moins l'un des
-- anciens plugins du même groupe était activé, et déduplique les tableaux
-- `pluginIds` de Wakies. Sûre à rejouer et sûre sur une base vierge.

--> statement-breakpoint
DO $$
DECLARE
  mapping CONSTANT jsonb := '{
    "air-quality": "meteo",
    "weather": "meteo",
    "wikipedia": "wikimedia",
    "wikidata": "wikimedia",
    "wiktionary": "wikimedia",
    "arxiv": "recherche-scientifique",
    "crossref": "recherche-scientifique",
    "openalex": "recherche-scientifique",
    "semantic-scholar": "recherche-scientifique",
    "eurostat": "statistiques",
    "world-bank": "statistiques",
    "json-toolbox": "dev-web-toolbox",
    "web-toolbox": "dev-web-toolbox",
    "hackernews": "dev-opensource",
    "stack-exchange": "dev-opensource",
    "pypi": "dev-opensource",
    "gitlab-public": "dev-opensource",
    "musicbrainz": "culture-oeuvres",
    "tvmaze": "culture-oeuvres",
    "open-library": "culture-oeuvres",
    "mobilite-fr": "mobilite-cartes",
    "openstreetmap": "mobilite-cartes"
  }'::jsonb;
  old_id text;
  new_id text;
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'PluginInstallation')) IS NOT NULL THEN
    FOR old_id, new_id IN SELECT key, value FROM jsonb_each_text(mapping)
    LOOP
      INSERT INTO "PluginInstallation" ("id", "userId", "pluginId", "version", "isEnabled", "settings", "installedAt", "updatedAt")
      SELECT
        gen_random_uuid(),
        p."userId",
        new_id,
        '1.0.0',
        bool_or(p."isEnabled"),
        COALESCE((array_agg(p."settings" ORDER BY p."updatedAt" DESC) FILTER (WHERE p."settings" IS NOT NULL))[1], '{}'::json),
        min(p."installedAt"),
        now()
      FROM "PluginInstallation" p
      WHERE p."pluginId" = old_id
      GROUP BY p."userId"
      ON CONFLICT ("userId", "pluginId")
      DO UPDATE SET
        "isEnabled" = "PluginInstallation"."isEnabled" OR EXCLUDED."isEnabled",
        "version" = EXCLUDED."version",
        "updatedAt" = now();

      DELETE FROM "PluginInstallation"
      WHERE "pluginId" = old_id;
    END LOOP;
  END IF;

  IF to_regclass(format('%I.%I', current_schema(), 'WakiesWakie')) IS NOT NULL THEN
    UPDATE "WakiesWakie" w
    SET "pluginIds" = (
      SELECT ARRAY(
        SELECT DISTINCT COALESCE(mapping ->> elem, elem)
        FROM unnest(w."pluginIds") AS elem
      )
    )
    WHERE w."pluginIds" IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM unnest(w."pluginIds") AS elem
        WHERE mapping ? elem
      );
  END IF;

  IF to_regclass(format('%I.%I', current_schema(), 'WakiesConversation')) IS NOT NULL THEN
    UPDATE "WakiesConversation" c
    SET "pluginIds" = (
      SELECT ARRAY(
        SELECT DISTINCT COALESCE(mapping ->> elem, elem)
        FROM unnest(c."pluginIds") AS elem
      )
    )
    WHERE c."pluginIds" IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM unnest(c."pluginIds") AS elem
        WHERE mapping ? elem
      );
  END IF;
END $$;
