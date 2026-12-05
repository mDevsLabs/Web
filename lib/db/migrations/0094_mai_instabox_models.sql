-- Migration 0094 : prise en charge du fournisseur Instabox ('mai-api') et
-- pré-déclaration des modèles mAI-1 / mAI-1.2 / mAI-1.5 dans openrouter_models.
--
-- Idempotente : sûre à rejouer sur une base déjà migrée.
-- La liste des modèles Instabox reste synchronisée dynamiquement via
-- GET /v1/models ; cette migration met à jour la contrainte de fournisseur,
-- adapte sync_openrouter_models aux identifiants sans préfixe '/' et enregistre
-- les métadonnées initiales des modèles connus.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('public.openrouter_models') IS NOT NULL THEN
    ALTER TABLE public.openrouter_models
      DROP CONSTRAINT IF EXISTS "openrouter_models_fournisseur_check";

    ALTER TABLE public.openrouter_models
      ADD CONSTRAINT "openrouter_models_fournisseur_check"
      CHECK ("fournisseur" IN ('openrouter', 'cometapi', 'mai-api'));
  END IF;
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.sync_openrouter_models(
  payload jsonb,
  started_at timestamp with time zone
)
RETURNS TABLE(upserted integer, retired integer, skipped boolean)
LANGUAGE plpgsql
AS $function$
DECLARE
  previous_sync timestamptz;
  has_mai_api boolean;
BEGIN
  IF payload IS NULL OR jsonb_typeof(payload) <> 'array' OR jsonb_array_length(payload) = 0
     OR started_at IS NULL THEN
    RAISE EXCEPTION 'Catalogue de modèles vide ou invalide';
  END IF;

  PERFORM pg_advisory_xact_lock(721004, 1);
  SELECT synced_at INTO previous_sync FROM public.openrouter_model_sync WHERE singleton;
  IF previous_sync IS NOT NULL AND previous_sync >= started_at THEN
    RETURN QUERY SELECT 0, 0, TRUE;
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(payload) AS x(fournisseur text)
    WHERE x.fournisseur = 'mai-api'
  ) INTO has_mai_api;

  INSERT INTO public.openrouter_models (
    id, name, description, created, context_length, max_output_tokens,
    architecture, pricing, supported_parameters, upstream, type, provider, fournisseur, last_seen_at
  )
  SELECT
    p.id,
    p.name,
    p.description,
    p.created,
    p.context_length,
    p.max_output_tokens,
    p.architecture,
    p.pricing,
    p.supported_parameters,
    p.upstream,
    COALESCE(p.type, 'chat'),
    COALESCE(
      NULLIF(p.provider, ''),
      CASE
        WHEN position('/' IN p.id) > 0 THEN split_part(p.id, '/', 1)
        ELSE 'mdevslabs'
      END
    ),
    COALESCE(NULLIF(p.fournisseur, ''), 'openrouter'),
    started_at
  FROM jsonb_to_recordset(payload) AS p (
    id text, name text, description text, created bigint, context_length integer,
    max_output_tokens integer, architecture jsonb, pricing jsonb,
    supported_parameters jsonb, upstream jsonb, type text, provider text, fournisseur text
  )
  ORDER BY p.id
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    created = EXCLUDED.created,
    context_length = EXCLUDED.context_length,
    max_output_tokens = EXCLUDED.max_output_tokens,
    architecture = EXCLUDED.architecture,
    pricing = EXCLUDED.pricing,
    supported_parameters = EXCLUDED.supported_parameters,
    upstream = EXCLUDED.upstream,
    type = EXCLUDED.type,
    provider = EXCLUDED.provider,
    fournisseur = EXCLUDED.fournisseur,
    is_available = TRUE,
    last_seen_at = started_at,
    updated_at = now();

  GET DIAGNOSTICS upserted = ROW_COUNT;

  UPDATE public.openrouter_models
  SET is_available = FALSE, updated_at = now()
  WHERE is_available
    AND last_seen_at < started_at
    AND (fournisseur <> 'mai-api' OR has_mai_api);

  GET DIAGNOSTICS retired = ROW_COUNT;

  UPDATE public.openrouter_model_sync SET synced_at = started_at WHERE singleton;
  skipped := FALSE;
  RETURN NEXT;
END;
$function$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('public.openrouter_models') IS NOT NULL THEN
    -- 1. mAI-1.5-Light (Gratuit pour tous)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1.5-Light',
      'mdevslabs',
      'mAI-1.5-Light',
      'Modèle léger 4B de la gamme mAI-1.5 hébergé dans le cloud sur Instabox : vision intégrée, raisonnement et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-08-28T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","response_format","seed"]'::jsonb,
      '{"id":"mAI-1.5-Light","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 2. mAI-1.2-Light (Gratuit pour tous)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1.2-Light',
      'mdevslabs',
      'mAI-1.2-Light',
      'Modèle léger 3B de la gamme mAI-1.2 hébergé dans le cloud sur Instabox : rapide, multimodal et adapté aux échanges quotidiens.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-07-22T00:00:00Z')::bigint,
      262144,
      16384,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","response_format","seed"]'::jsonb,
      '{"id":"mAI-1.2-Light","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 3. mAI-1-Light (Gratuit pour tous)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1-Light',
      'mdevslabs',
      'mAI-1-Light',
      'Modèle léger 3B première génération hébergé dans le cloud sur Instabox pour les réponses texte instantanées.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-07-11T00:00:00Z')::bigint,
      131072,
      8192,
      '{"input_modalities":["text"],"output_modalities":["text"],"modality":"text->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","response_format","seed"]'::jsonb,
      '{"id":"mAI-1-Light","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 4. mAI-1.5-Opal (Plus, Pro, Max)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1.5-Opal',
      'mdevslabs',
      'mAI-1.5-Opal',
      'Modèle polyvalent 27B de la gamme mAI-1.5 hébergé dans le cloud sur Instabox avec vision, raisonnement et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-08-28T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","response_format","seed"]'::jsonb,
      '{"id":"mAI-1.5-Opal","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 5. mAI-1.5-Apex (Plus, Pro, Max)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1.5-Apex',
      'mdevslabs',
      'mAI-1.5-Apex',
      'Modèle 9B haute performance de la gamme mAI-1.5 hébergé dans le cloud sur Instabox avec vision, raisonnement et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-08-28T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","response_format","seed"]'::jsonb,
      '{"id":"mAI-1.5-Apex","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 6. mAI-1.2-Opal (Plus, Pro, Max)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1.2-Opal',
      'mdevslabs',
      'mAI-1.2-Opal',
      'Modèle polyvalent 33B de la gamme mAI-1.2 hébergé dans le cloud sur Instabox pour la rédaction, le code et l''analyse.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-07-22T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text"],"output_modalities":["text"],"modality":"text->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","response_format","seed"]'::jsonb,
      '{"id":"mAI-1.2-Opal","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 7. mAI-1.2-Apex (Plus, Pro, Max)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1.2-Apex',
      'mdevslabs',
      'mAI-1.2-Apex',
      'Modèle 9B de la gamme mAI-1.2 hébergé dans le cloud sur Instabox avec vision et raisonnement avancé.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-07-22T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","response_format","seed"]'::jsonb,
      '{"id":"mAI-1.2-Apex","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 8. mAI-1 (Plus, Pro, Max)
    INSERT INTO public.openrouter_models (
      id, provider, name, description, created, context_length, max_output_tokens,
      architecture, pricing, supported_parameters, upstream, overrides,
      "isActive", is_available, last_seen_at, updated_at, type, fournisseur
    )
    SELECT
      'mAI-1',
      'mdevslabs',
      'mAI-1',
      'Modèle multimodal 12B première génération hébergé dans le cloud sur Instabox pour le raisonnement, le code et la vision.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-07-11T00:00:00Z')::bigint,
      262144,
      16384,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","response_format","seed"]'::jsonb,
      '{"id":"mAI-1","object":"model","owned_by":"mDevsLabs","reasoning":{"default_enabled":false,"mandatory":false}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'mai-api'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';
  END IF;
END $$;
