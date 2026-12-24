-- Migration 0154 : mise a jour des metadonnees de la famille cloud mAI-3
-- (sortie maximale 128K, modalites texte/image/fichier, efforts low..xhigh)
-- et masquage strict des identifiants sous-jacents lors des synchronisations.
--
-- Idempotente : sure a rejouer sur une base deja migree.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'openrouter_models')) IS NOT NULL THEN
    -- 1. mAI-3-Opal (Cloud 1M, sortie 128K — Plus, Pro, Max)
    INSERT INTO openrouter_models (
      id,
      provider,
      name,
      description,
      created,
      context_length,
      max_output_tokens,
      architecture,
      pricing,
      supported_parameters,
      upstream,
      overrides,
      "isActive",
      is_available,
      last_seen_at,
      updated_at,
      type,
      fournisseur
    )
    SELECT
      'mai-3-opal',
      'mdevslabs',
      'mAI-3-Opal',
      'Fleuron de la famille mAI-3 servi dans le cloud (1M tokens) : raisonnement de pointe, genie logiciel agentique, vision documentaire et spatiale, et appels d''outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-21T00:00:00Z')::bigint,
      1000000,
      128000,
      '{"input_modalities":["text","image","file"],"output_modalities":["text"],"modality":"text+image+file->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","tools","tool_choice","reasoning","include_reasoning","response_format","stop","seed"]'::jsonb,
      '{"id":"mai-3-opal","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"high","default_enabled":true,"mandatory":false,"supported_efforts":["low","medium","high","xhigh"]}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'openrouter'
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
      fournisseur = 'openrouter';

    -- 2. mAI-3-Apex (Cloud 1M, sortie 128K — Plus, Pro, Max)
    INSERT INTO openrouter_models (
      id,
      provider,
      name,
      description,
      created,
      context_length,
      max_output_tokens,
      architecture,
      pricing,
      supported_parameters,
      upstream,
      overrides,
      "isActive",
      is_available,
      last_seen_at,
      updated_at,
      type,
      fournisseur
    )
    SELECT
      'mai-3-apex',
      'mdevslabs',
      'mAI-3-Apex',
      'Modele cloud haute performance de la famille mAI-3 (1M tokens) : code agentique et raisonnement precis au meilleur rapport qualite/prix, compatible images, fichiers et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-21T00:00:00Z')::bigint,
      1000000,
      128000,
      '{"input_modalities":["text","image","file"],"output_modalities":["text"],"modality":"text+image+file->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","tools","tool_choice","reasoning","include_reasoning","response_format","stop","seed"]'::jsonb,
      '{"id":"mai-3-apex","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"high","default_enabled":true,"mandatory":false,"supported_efforts":["low","medium","high","xhigh"]}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'openrouter'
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
      fournisseur = 'openrouter';

    -- 3. mAI-3-Omni (Cloud 1M, sortie 128K — Gratuit pour tous)
    INSERT INTO openrouter_models (
      id,
      provider,
      name,
      description,
      created,
      context_length,
      max_output_tokens,
      architecture,
      pricing,
      supported_parameters,
      upstream,
      overrides,
      "isActive",
      is_available,
      last_seen_at,
      updated_at,
      type,
      fournisseur
    )
    SELECT
      'mai-3-omni',
      'mdevslabs',
      'mAI-3-Omni',
      'Modele cloud agile et gratuit de la famille mAI-3 (1M tokens) pour le quotidien, la reflexion legere, la vision documentaire et les appels d''outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-21T00:00:00Z')::bigint,
      1000000,
      128000,
      '{"input_modalities":["text","image","file"],"output_modalities":["text"],"modality":"text+image+file->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{"completion":"0","prompt":"0"}'::jsonb,
      '["max_tokens","temperature","top_p","tools","tool_choice","reasoning","include_reasoning","response_format","stop","seed"]'::jsonb,
      '{"id":"mai-3-omni","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"low","default_enabled":true,"mandatory":false,"supported_efforts":["low","medium","high","xhigh"]}}'::jsonb,
      '{}'::jsonb,
      TRUE,
      TRUE,
      now(),
      now(),
      'chat',
      'openrouter'
    ON CONFLICT (id) DO UPDATE SET
      provider = EXCLUDED.provider,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      context_length = EXCLUDED.context_length,
      max_output_tokens = EXCLUDED.max_output_tokens,
      architecture = EXCLUDED.architecture,
      pricing = EXCLUDED.pricing,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'openrouter';

    -- Opacite stricte : desactiver tout enregistrement direct des modeles sous-jacents.
    UPDATE openrouter_models
    SET "isActive" = FALSE,
        is_available = FALSE,
        updated_at = now()
    WHERE LOWER(split_part(id, ':', 1)) IN (
      'anthropic/claude-opus-5.6',
      'anthropic/claude-sonnet-5.6',
      'anthropic/claude-haiku-5.5',
      'google/gemini-4-carbon',
      'google/gemini-4-neon',
      'google/gemini-4-hydrogen'
    );
  END IF;
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION sync_openrouter_models(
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
    RAISE EXCEPTION 'Catalogue de modeles vide ou invalide';
  END IF;

  PERFORM pg_advisory_xact_lock(721004, 1);
  SELECT synced_at INTO previous_sync FROM openrouter_model_sync WHERE singleton;
  IF previous_sync IS NOT NULL AND previous_sync >= started_at THEN
    RETURN QUERY SELECT 0, 0, TRUE;
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(payload) AS x(fournisseur text)
    WHERE x.fournisseur = 'mai-api'
  ) INTO has_mai_api;

  INSERT INTO openrouter_models (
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
  WHERE LOWER(split_part(p.id, ':', 1)) NOT IN (
    'anthropic/claude-opus-5.6',
    'anthropic/claude-sonnet-5.6',
    'anthropic/claude-haiku-5.5',
    'google/gemini-4-carbon',
    'google/gemini-4-neon',
    'google/gemini-4-hydrogen'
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

  UPDATE openrouter_models
  SET is_available = FALSE, updated_at = now()
  WHERE is_available
    AND last_seen_at < started_at
    AND (fournisseur <> 'mai-api' OR has_mai_api)
    AND NOT (
      provider = 'mdevslabs'
      AND fournisseur = 'openrouter'
      AND id ~* '^mai-(?:2(?:\.5)?|3)-(?:opal|apex|omni|mini)$|^mai-2$'
    );

  GET DIAGNOSTICS retired = ROW_COUNT;

  UPDATE openrouter_models
  SET "isActive" = FALSE,
      is_available = FALSE,
      updated_at = now()
  WHERE LOWER(split_part(id, ':', 1)) IN (
    'anthropic/claude-opus-5.6',
    'anthropic/claude-sonnet-5.6',
    'anthropic/claude-haiku-5.5',
    'google/gemini-4-carbon',
    'google/gemini-4-neon',
    'google/gemini-4-hydrogen'
  );

  UPDATE openrouter_model_sync SET synced_at = started_at WHERE singleton;
  skipped := FALSE;
  RETURN NEXT;
END;
$function$;
