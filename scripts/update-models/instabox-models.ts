import { asJsonObject, type JsonObject, readEnv } from "./shared";

// Préréglages de métadonnées et récupération des modèles Instabox (mAI cloud).

const INSTABOX_MODEL_PRESETS: Record<
  string,
  {
    architecture: {
      input_modalities: string[];
      instruct_type: null;
      modality: string;
      output_modalities: string[];
      tokenizer: string;
    };
    context_length: number;
    created: number;
    description: string;
    max_output_tokens: number;
    reasoning: JsonObject;
  }
> = {
  "mai-1": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_783_728_000,
    description:
      "Modèle multimodal 12B première génération hébergé dans le cloud sur Instabox pour le raisonnement, le code et la vision.",
    max_output_tokens: 16_384,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1-light": {
    architecture: {
      input_modalities: ["text"],
      instruct_type: null,
      modality: "text->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 131_072,
    created: 1_783_728_000,
    description:
      "Modèle léger 3B première génération hébergé dans le cloud sur Instabox pour les réponses texte instantanées.",
    max_output_tokens: 8192,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1.2-apex": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_784_678_400,
    description:
      "Modèle 9B de la gamme mAI-1.2 hébergé dans le cloud sur Instabox avec vision et raisonnement avancé.",
    max_output_tokens: 32_768,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1.2-light": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_784_678_400,
    description:
      "Modèle léger 3B de la gamme mAI-1.2 hébergé dans le cloud sur Instabox : rapide, multimodal et adapté aux échanges quotidiens.",
    max_output_tokens: 16_384,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1.2-opal": {
    architecture: {
      input_modalities: ["text"],
      instruct_type: null,
      modality: "text->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_784_678_400,
    description:
      "Modèle polyvalent 33B de la gamme mAI-1.2 hébergé dans le cloud sur Instabox pour la rédaction, le code et l'analyse.",
    max_output_tokens: 32_768,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1.5-apex": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_787_875_200,
    description:
      "Modèle 9B haute performance de la gamme mAI-1.5 hébergé dans le cloud sur Instabox avec vision, raisonnement et outils.",
    max_output_tokens: 32_768,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1.5-light": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_787_875_200,
    description:
      "Modèle léger 4B de la gamme mAI-1.5 hébergé dans le cloud sur Instabox : vision intégrée, raisonnement et outils.",
    max_output_tokens: 32_768,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-1.5-opal": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_787_875_200,
    description:
      "Modèle polyvalent 27B de la gamme mAI-1.5 hébergé dans le cloud sur Instabox avec vision, raisonnement et outils.",
    max_output_tokens: 32_768,
    reasoning: { default_enabled: false, mandatory: false },
  },
  "mai-3-coder-oss": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_797_292_800,
    description:
      "Modèle open source spécialisé code 4B de la famille mAI-3 (local et cloud via API mAI, 256K) pour coder dans de multiples langages, avec vision et outils.",
    max_output_tokens: 32_768,
    reasoning: {
      default_effort: "medium",
      default_enabled: true,
      mandatory: false,
      supported_efforts: ["low", "medium", "high"],
    },
  },
  "mai-3-omni-oss": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_797_292_800,
    description:
      "Modèle open source compact 2B de la famille mAI-3 (local et cloud gratuit via API mAI, 256K) pour la vitesse, l'efficacité et le quotidien, avec vision et outils.",
    max_output_tokens: 32_768,
    reasoning: {
      default_effort: "low",
      default_enabled: false,
      mandatory: false,
      supported_efforts: ["low", "medium", "high"],
    },
  },
  "mai-3-oss": {
    architecture: {
      input_modalities: ["text", "image"],
      instruct_type: null,
      modality: "text+image->text",
      output_modalities: ["text"],
      tokenizer: "Other",
    },
    context_length: 262_144,
    created: 1_797_292_800,
    description:
      "Modèle open source 4B de la famille mAI-3 (local et cloud via API mAI, 256K) pour la réflexion légère et les tâches moyennes, avec vision et outils.",
    max_output_tokens: 32_768,
    reasoning: {
      default_effort: "medium",
      default_enabled: true,
      mandatory: false,
      supported_efforts: ["low", "medium", "high"],
    },
  },
};

export async function fetchInstaboxSyncModels(
  maiApiKey?: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
  baseUrl = "https://mai.tunnel.to/v1"
): Promise<JsonObject[]> {
  const key = (maiApiKey ?? readEnv("MAI_API_KEY"))?.trim();
  if (!key) {
    return [];
  }

  try {
    const endpoint = `${baseUrl.replace(/\/+$/, "")}/models`;
    const res = await fetcher(endpoint, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${key}`,
      },
      signal,
    });
    if (!res.ok) {
      console.warn(`[Instabox] Échec HTTP ${res.status} sur GET /v1/models`);
      return [];
    }
    const json = asJsonObject(await res.json());
    const list = Array.isArray(json.data) ? json.data : [];
    const seen = new Set<string>();
    const normalized: JsonObject[] = [];

    for (const rawItem of list) {
      const m = asJsonObject(rawItem);
      const id = typeof m.id === "string" ? m.id.trim() : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const preset = INSTABOX_MODEL_PRESETS[id.toLowerCase()];
      const vision = preset
        ? preset.architecture.input_modalities.includes("image")
        : /(?:vision|vl|multimodal)/i.test(id);
      const architecture = preset?.architecture ?? {
        input_modalities: vision ? ["text", "image"] : ["text"],
        instruct_type: null,
        modality: vision ? "text+image->text" : "text->text",
        output_modalities: ["text"],
        tokenizer: "Other",
      };

      normalized.push({
        architecture,
        context_length: preset?.context_length ?? 128_000,
        created:
          Number.isSafeInteger(m.created) && Number(m.created) > 0
            ? Number(m.created)
            : (preset?.created ?? Math.floor(Date.now() / 1000)),
        description:
          typeof m.description === "string" && m.description.trim()
            ? m.description.trim()
            : (preset?.description ??
              `Modèle ${id} hébergé dans le cloud sur Instabox.`),
        fournisseur: "mai-api",
        id,
        max_output_tokens: preset?.max_output_tokens ?? 16_384,
        name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : id,
        pricing: asJsonObject(m.pricing),
        provider: "mdevslabs",
        reasoning: preset?.reasoning ?? null,
        supported_parameters: Array.isArray(m.supported_parameters)
          ? [...new Set<string>(m.supported_parameters)]
          : [
              "max_tokens",
              "temperature",
              "top_p",
              "stream",
              "stop",
              "tools",
              "response_format",
              "seed",
            ],
        type: "chat",
        upstream: {
          ...m,
          id,
          object: typeof m.object === "string" ? m.object : "model",
          owned_by:
            typeof m.owned_by === "string" && m.owned_by.trim()
              ? m.owned_by.trim()
              : "mDevsLabs",
          ...(preset ? { reasoning: preset.reasoning } : {}),
        },
      });
    }

    return normalized;
  } catch (err: unknown) {
    console.warn(
      "[Instabox] Échec fetch modèles :",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}
