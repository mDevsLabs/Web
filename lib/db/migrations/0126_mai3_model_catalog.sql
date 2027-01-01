-- Migration 0126 : déclarer la famille mAI-3 (Cloud 1M + OSS 256K sur Instabox)
-- dans openrouter_models, masquer strictement les modèles Google sous-jacents
-- et protéger les alias souverains lors des synchronisations OpenRouter.
--
-- Idempotente : sûre à rejouer sur une base déjà migrée.

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'openrouter_models')) IS NOT NULL THEN
    -- 1. mAI-3-Opal (Cloud 1M — Plus, Pro, Max)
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
      'Fleuron de la famille mAI-3 servi dans le cloud (1M tokens) : tâches complexes, raisonnement approfondi, ingénierie logicielle avancée, vision et appels d''outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-15T00:00:00Z')::bigint,
      1000000,
      256000,
      '{"input_modalities":["text","image","file"],"output_modalities":["text"],"modality":"text+image+file->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","tools","tool_choice","reasoning","include_reasoning","response_format","stop","seed"]'::jsonb,
      '{"id":"mai-3-opal","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"high","default_enabled":true,"mandatory":false,"supported_efforts":["low","medium","high"]}}'::jsonb,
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

    -- 2. mAI-3-Apex (Cloud 1M — Plus, Pro, Max)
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
      'Modèle cloud haute performance de la famille mAI-3 (1M tokens) : intelligence à bas coût au meilleur rapport qualité/prix, compatible images et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-15T00:00:00Z')::bigint,
      1000000,
      256000,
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

    -- 3. mAI-3-Omni (Cloud 1M — Gratuit pour tous)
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
      'Modèle cloud agile de la famille mAI-3 (1M tokens) pour le quotidien et la réflexion légère, compatible images et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-15T00:00:00Z')::bigint,
      1000000,
      128000,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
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

    -- 4. mAI-3-OSS (Local & Open Source via Instabox 256K — Plus, Pro, Max)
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
      'mAI-3-OSS',
      'mdevslabs',
      'mAI-3-OSS',
      'Modèle open source 4B de la famille mAI-3 (local et cloud via API mAI, 256K) pour la réflexion légère et les tâches moyennes, avec vision et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-15T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","tool_choice","reasoning","include_reasoning","response_format","seed"]'::jsonb,
      '{"id":"mAI-3-OSS","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"medium","default_enabled":true,"mandatory":false,"supported_efforts":["low","medium","high"]}}'::jsonb,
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

    -- 5. mAI-3-Omni-OSS (Local & Open Source via Instabox 256K — Gratuit pour tous)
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
      'mAI-3-Omni-OSS',
      'mdevslabs',
      'mAI-3-Omni-OSS',
      'Modèle open source compact 2B de la famille mAI-3 (local et cloud gratuit via API mAI, 256K) pour la vitesse, l''efficacité et le quotidien, avec vision et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-15T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{"completion":"0","prompt":"0"}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","tool_choice","reasoning","include_reasoning","response_format","seed"]'::jsonb,
      '{"id":"mAI-3-Omni-OSS","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"low","default_enabled":false,"mandatory":false,"supported_efforts":["low","medium","high"]}}'::jsonb,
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
      pricing = EXCLUDED.pricing,
      supported_parameters = EXCLUDED.supported_parameters,
      upstream = EXCLUDED.upstream,
      "isActive" = TRUE,
      is_available = TRUE,
      last_seen_at = now(),
      updated_at = now(),
      type = 'chat',
      fournisseur = 'mai-api';

    -- 6. mAI-3-Coder-OSS (Local & Open Source via Instabox 256K — Plus, Pro, Max)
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
      'mAI-3-Coder-OSS',
      'mdevslabs',
      'mAI-3-Coder-OSS',
      'Modèle open source spécialisé code 4B de la famille mAI-3 (local et cloud via API mAI, 256K) pour coder dans de multiples langages, avec vision et outils.',
      EXTRACT(EPOCH FROM TIMESTAMPTZ '2026-12-15T00:00:00Z')::bigint,
      262144,
      32768,
      '{"input_modalities":["text","image"],"output_modalities":["text"],"modality":"text+image->text","tokenizer":"Other","instruct_type":null}'::jsonb,
      '{}'::jsonb,
      '["max_tokens","temperature","top_p","stream","stop","tools","tool_choice","reasoning","include_reasoning","response_format","seed"]'::jsonb,
      '{"id":"mAI-3-Coder-OSS","object":"model","owned_by":"mDevsLabs","reasoning":{"default_effort":"medium","default_enabled":true,"mandatory":false,"supported_efforts":["low","medium","high"]}}'::jsonb,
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

    -- Opacité totale : désactiver tout enregistrement direct des modèles Google sous-jacents.
    UPDATE openrouter_models
    SET "isActive" = FALSE,
        is_available = FALSE,
        updated_at = now()
    WHERE LOWER(split_part(id, ':', 1)) IN (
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
    RAISE EXCEPTION 'Catalogue de modèles vide ou invalide';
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
    'google/gemini-4-carbon',
    'google/gemini-4-neon',
    'google/gemini-4-hydrogen'
  );

  UPDATE openrouter_model_sync SET synced_at = started_at WHERE singleton;
  skipped := FALSE;
  RETURN NEXT;
END;
$function$;

--> statement-breakpoint
-- Alignement des valeurs DEFAULT des tables agents et planification sur DEFAULT_CHAT_MODEL ('mai-3-omni').
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'AgentTemplate')) IS NOT NULL THEN
    ALTER TABLE "AgentTemplate"
      ALTER COLUMN "defaultModelId" SET DEFAULT 'mai-3-omni';
  END IF;
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'Agent')) IS NOT NULL THEN
    ALTER TABLE "Agent"
      ALTER COLUMN "defaultModelId" SET DEFAULT 'mai-3-omni';
  END IF;
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass(format('%I.%I', current_schema(), 'ScheduledMessage')) IS NOT NULL THEN
    ALTER TABLE "ScheduledMessage"
      ALTER COLUMN "modelId" SET DEFAULT 'mai-3-omni';
  END IF;
EXCEPTION
  WHEN undefined_table THEN NULL;
END $$;

