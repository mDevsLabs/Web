import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  applyModelConflictWrites,
  detectOpenRouterModelType,
  findModelConflicts,
  hasTextOnlyOutput,
  invalidateModelCatalog,
  isExcludedOpenRouterSyncModelId,
  type ModelConflictResolver,
  preferFreeVariantsOnly,
  resolveModelConflicts,
  type SqlClient,
  type StoredSyncModel,
} from "../lib/ai/openrouter-models.ts";

async function connectDatabase(url: string) {
  const { neon } = await import("@neondatabase/serverless");
  return neon(url);
}

type JsonObject = Record<string, any>;

function object(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function positiveInteger(value: unknown, fallback: number): number {
  return Number.isSafeInteger(value) &&
    Number(value) > 0 &&
    Number(value) <= 2_147_483_647
    ? Number(value)
    : fallback;
}

export function normalizeOpenRouterModels(
  data: unknown,
  options: { allowSpeech?: boolean } = {}
): JsonObject[] {
  if (!Array.isArray(data) || !data.length) {
    throw new Error("OpenRouter a renvoyé un catalogue vide ou invalide.");
  }
  const allowSpeech = options.allowSpeech ?? true;
  const ids = new Set<string>();
  const models = data
    .filter((value) => {
      const m = object(value);
      const id = m.id;
      if (typeof id === "string" && isExcludedOpenRouterSyncModelId(id)) {
        return false;
      }
      const detectedType = detectOpenRouterModelType(m);
      if (detectedType === "audio") {
        return allowSpeech;
      }
      // Exclure tout modèle OpenRouter non-TTS dont la sortie ne consiste pas
      // exclusivement en du texte (ex. `google/lyria-4` en `text+audio`,
      // modèles générant des images ou de la vidéo en plus du texte).
      return detectedType === "chat" && hasTextOnlyOutput(m);
    })
    .map((value) => {
      const m = object(value);
      if (
        typeof m.id !== "string" ||
        !m.id ||
        m.id !== m.id.trim() ||
        ids.has(m.id) ||
        !m.id.includes("/")
      ) {
        throw new Error(
          "Le catalogue contient un identifiant invalide ou dupliqué."
        );
      }
      ids.add(m.id);
      if (
        m.supported_parameters !== null &&
        m.supported_parameters !== undefined &&
        (!Array.isArray(m.supported_parameters) ||
          m.supported_parameters.some(
            (p: unknown) => typeof p !== "string" || !p
          ))
      ) {
        throw new Error(`supported_parameters invalide pour ${m.id}`);
      }
      const name = typeof m.name === "string" && m.name ? m.name : m.id;
      const providerPrefix = name.match(/^\s*([^:]+?)\s*:\s*(.+?)\s*$/);
      const displayName =
        providerPrefix &&
        providerPrefix[1].replace(/[-_\s]/g, "").toLowerCase() ===
          m.id
            .split("/")[0]
            .replace(/[-_\s]/g, "")
            .toLowerCase()
          ? providerPrefix[2].trim()
          : name;

      const labo = m.id.split("/")[0] || "inconnu";
      const modelType = detectOpenRouterModelType(m);

      return {
        architecture: object(m.architecture),
        context_length: positiveInteger(m.context_length, 128_000),
        created:
          Number.isSafeInteger(m.created) && m.created >= 0 ? m.created : 0,
        description: typeof m.description === "string" ? m.description : "",
        fournisseur: "openrouter",
        id: m.id,
        max_output_tokens: positiveInteger(
          m.top_provider?.max_completion_tokens,
          4096
        ),
        name: displayName,
        pricing: object(m.pricing),
        provider: labo,
        reasoning:
          m.reasoning && typeof m.reasoning === "object" ? m.reasoning : null,
        supported_parameters: [
          ...new Set<string>(m.supported_parameters ?? []),
        ],
        type: modelType,
        upstream: m,
      };
    });
  return preferFreeVariantsOnly(models as Array<JsonObject & { id: string }>);
}

export const FALLBACK_COMET_IMAGE_MODELS: JsonObject[] = [
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_722_470_400,
    description:
      "Modèle ultra-rapide en 4 étapes par Black Forest Labs (Text-to-Image).",
    fournisseur: "cometapi",
    id: "black-forest-labs/flux-schnell",
    max_output_tokens: 1,
    name: "FLUX.1 Schnell",
    pricing: {},
    provider: "black-forest-labs",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "black-forest-labs" },
  },
  {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_722_470_400,
    description:
      "Modèle phare de synthèse photoréaliste et artistique par Black Forest Labs.",
    fournisseur: "cometapi",
    id: "black-forest-labs/flux-dev",
    max_output_tokens: 1,
    name: "FLUX.1 Dev",
    pricing: {},
    provider: "black-forest-labs",
    supported_parameters: ["text-to-image", "image-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "black-forest-labs" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_727_827_200,
    description:
      "Sommet de la qualité visuelle, cohérence typographique et détails avancés par Black Forest Labs.",
    fournisseur: "cometapi",
    id: "black-forest-labs/flux-pro",
    max_output_tokens: 1,
    name: "FLUX 1.1 Pro",
    pricing: {},
    provider: "black-forest-labs",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "black-forest-labs" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_730_419_200,
    description:
      "Version Ultra haute résolution avec photoréalisme extrême par Black Forest Labs.",
    fournisseur: "cometapi",
    id: "black-forest-labs/flux-1.1-pro-ultra",
    max_output_tokens: 1,
    name: "FLUX 1.1 Pro Ultra",
    pricing: {},
    provider: "black-forest-labs",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "black-forest-labs" },
  },
  {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_729_641_600,
    description:
      "Modèle phare de 8 milliards de paramètres de Stability AI pour une variété stylistique maximale.",
    fournisseur: "cometapi",
    id: "stabilityai/stable-diffusion-3.5-large",
    max_output_tokens: 1,
    name: "Stable Diffusion 3.5 Large",
    pricing: {},
    provider: "stabilityai",
    supported_parameters: ["text-to-image", "image-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "stabilityai" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_729_641_600,
    description:
      "Version accélérée en 4 étapes de Stable Diffusion 3.5 Large par Stability AI.",
    fournisseur: "cometapi",
    id: "stabilityai/stable-diffusion-3.5-large-turbo",
    max_output_tokens: 1,
    name: "Stable Diffusion 3.5 Large Turbo",
    pricing: {},
    provider: "stabilityai",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "stabilityai" },
  },
  {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_690_848_000,
    description: "Modèle SDXL 1.0 haute résolution de Stability AI.",
    fournisseur: "cometapi",
    id: "stabilityai/sdxl",
    max_output_tokens: 1,
    name: "Stable Diffusion XL 1.0",
    pricing: {},
    provider: "stabilityai",
    supported_parameters: ["text-to-image", "image-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "stabilityai" },
  },
  {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_718_064_000,
    description:
      "Génération stylisée haut de gamme avec esthétique cinématique via Midjourney v6.",
    fournisseur: "cometapi",
    id: "midjourney/v6",
    max_output_tokens: 1,
    name: "Midjourney v6",
    pricing: {},
    provider: "midjourney",
    supported_parameters: [
      "text-to-image",
      "image-to-image",
      "upscale",
      "variation",
    ],
    type: "image",
    upstream: { form: "midjourney-pipeline", owned_by: "midjourney" },
  },
  {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_722_384_000,
    description:
      "Dernière itération du moteur Midjourney v6.1 avec cohérence accrue.",
    fournisseur: "cometapi",
    id: "midjourney/v6.1",
    max_output_tokens: 1,
    name: "Midjourney v6.1",
    pricing: {},
    provider: "midjourney",
    supported_parameters: [
      "text-to-image",
      "image-to-image",
      "upscale",
      "variation",
    ],
    type: "image",
    upstream: { form: "midjourney-pipeline", owned_by: "midjourney" },
  },
  {
    architecture: {
      input_modalities: ["text", "image"],
      modality: "text+image->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_730_419_200,
    description:
      "Génération vectorielle et matricielle spécialisée dans le design graphique par Recraft AI.",
    fournisseur: "cometapi",
    id: "recraft-ai/recraft-v3",
    max_output_tokens: 1,
    name: "Recraft V3",
    pricing: {},
    provider: "recraft-ai",
    supported_parameters: ["text-to-image", "image-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "recraft-ai" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_724_284_800,
    description: "Modèle phare de rendu de texte dans l'image par Ideogram AI.",
    fournisseur: "cometapi",
    id: "ideogram-ai/ideogram-v2",
    max_output_tokens: 1,
    name: "Ideogram V2",
    pricing: {},
    provider: "ideogram-ai",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "ideogram-ai" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_698_796_800,
    description:
      "Modèle DALL-E 3 d'OpenAI pour la synthèse d'images haute fidélité.",
    fournisseur: "cometapi",
    id: "openai/dall-e-3",
    max_output_tokens: 1,
    name: "DALL-E 3",
    pricing: {},
    provider: "openai",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "openai" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_723_680_000,
    description:
      "Modèle de synthèse photoréaliste de Google DeepMind Imagen 3.",
    fournisseur: "cometapi",
    id: "google/imagen-3",
    max_output_tokens: 1,
    name: "Google Imagen 3",
    pricing: {},
    provider: "google",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "google" },
  },
  {
    architecture: {
      input_modalities: ["text"],
      modality: "text->image",
      output_modalities: ["image"],
    },
    context_length: 4096,
    created: 1_730_000_000,
    description: "Modèle ultra-rapide de génération photoréaliste par Luma AI.",
    fournisseur: "cometapi",
    id: "luma/photon",
    max_output_tokens: 1,
    name: "Luma Photon",
    pricing: {},
    provider: "luma",
    supported_parameters: ["text-to-image"],
    type: "image",
    upstream: { form: "openai-standard", owned_by: "luma" },
  },
];

export async function fetchCometImageModels(
  apiKey?: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<JsonObject[]> {
  const cometKey = (apiKey ?? env("COMET_API_KEY"))?.trim();
  if (!cometKey) {
    throw new Error(
      "COMET_API_KEY est requis pour synchroniser les modèles d'images CometAPI (refus d'écraser le catalogue avec des modèles de repli)."
    );
  }

  try {
    console.log(
      "[CometAPI] Récupération de https://api.cometapi.com/v1/models..."
    );
    const res = await fetcher("https://api.cometapi.com/v1/models", {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${cometKey}`,
      },
      signal,
    });
    if (!res.ok) {
      console.warn(
        `[CometAPI] Réponse HTTP ${res.status}, utilisation des modèles de repli.`
      );
      return FALLBACK_COMET_IMAGE_MODELS;
    }
    const json = await res.json();
    const rawList: any[] = json?.data || json?.models || [];
    if (!Array.isArray(rawList) || !rawList.length) {
      console.warn(
        "[CometAPI] Liste vide renvoyée par l'API, utilisation des modèles de repli."
      );
      return FALLBACK_COMET_IMAGE_MODELS;
    }

    const imageModels = rawList.filter((m: any) => {
      if (!m?.id) return false;
      const idLower = String(m.id).toLowerCase();
      const mType = String(m.type || m.object || "").toLowerCase();
      return (
        mType.includes("image") ||
        idLower.includes("flux") ||
        idLower.includes("diffusion") ||
        idLower.includes("dall-e") ||
        idLower.includes("midjourney") ||
        idLower.includes("mj-") ||
        idLower.includes("recraft") ||
        idLower.includes("ideogram") ||
        idLower.includes("imagen") ||
        idLower.includes("photon") ||
        idLower.includes("sdxl")
      );
    });

    if (!imageModels.length) {
      console.warn(
        `[CometAPI] Aucun modèle d'image détecté parmi ${rawList.length} entrée(s), utilisation des modèles de repli.`
      );
      return FALLBACK_COMET_IMAGE_MODELS;
    }

    const seenIds = new Set<string>();
    const normalized: JsonObject[] = [];

    for (const m of imageModels) {
      let rawId = String(m.id).trim();
      if (!rawId.includes("/")) {
        const org = String(m.owned_by || "").trim();
        rawId = org ? `${org}/${rawId}` : `cometapi/${rawId}`;
      }
      if (seenIds.has(rawId)) continue;
      seenIds.add(rawId);

      const rawLabo = rawId.split("/")[0] || "cometapi";
      // Les modèles Flux proviennent de Black Forest Labs même si CometAPI les
      // expose sous `owned_by: "custom"` ou un canal tiers.
      const labo = rawId.toLowerCase().includes("flux")
        ? "black-forest-labs"
        : rawLabo;
      const name =
        typeof m.name === "string" && m.name
          ? m.name
          : rawId.split("/")[1] || rawId;

      normalized.push({
        architecture: {
          input_modalities: ["text"],
          modality: "text->image",
          output_modalities: ["image"],
        },
        context_length: 4096,
        created: Number.isSafeInteger(m.created)
          ? m.created
          : Math.floor(Date.now() / 1000),
        description:
          typeof m.description === "string"
            ? m.description
            : `Modèle d'image ${name}`,
        fournisseur: "cometapi",
        id: rawId,
        max_output_tokens: 1,
        name,
        pricing: object(m.pricing),
        provider: labo,
        supported_parameters: Array.isArray(m.features)
          ? m.features
          : ["text-to-image"],
        type: "image",
        upstream: m,
      });
    }

    console.log(
      `[CometAPI] ${rawList.length} modèle(s) reçu(s), ${imageModels.length} modèle(s) d'image filtré(s), ${normalized.length} normalisé(s).`
    );
    return normalized.length ? normalized : FALLBACK_COMET_IMAGE_MODELS;
  } catch (err: any) {
    console.warn("[CometAPI] Échec fetch modèles :", err?.message || err);
    return FALLBACK_COMET_IMAGE_MODELS;
  }
}

const INSTABOX_MODEL_PRESETS: Record<
  string,
  {
    architecture: JsonObject;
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
  const key = (maiApiKey ?? env("MAI_API_KEY"))?.trim();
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
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    const seen = new Set<string>();
    const normalized: JsonObject[] = [];

    for (const rawItem of list) {
      const m = object(rawItem);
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
        pricing: object(m.pricing),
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
  } catch (err: any) {
    console.warn("[Instabox] Échec fetch modèles :", err?.message || err);
    return [];
  }
}

export interface SyncOptions {
  apiKey?: string;
  cometApiKey?: string;
  fetcher?: typeof fetch;
  instaboxBaseUrl?: string;
  maiApiKey?: string;
  // Fourni par la CLI admin : chaque conflit est arbitré. Absent (cron
  // automatique), la version de la base de données est conservée sans interaction.
  resolveConflict?: ModelConflictResolver;
  signal?: AbortSignal;
}

function env(name: string): string | undefined {
  return process.env[name];
}

export async function updateModels(sql?: SqlClient, options: SyncOptions = {}) {
  const startedMs = Date.now();
  const databaseUrl = sql
    ? undefined
    : env("DATABASE_URL") || env("POSTGRES_URL");
  if (!sql && !databaseUrl) {
    throw new Error("DATABASE_URL (ou POSTGRES_URL) est requis.");
  }
  if (!sql) {
    console.log("[updateModels] Connexion à la base de données PostgreSQL...");
  }
  const db: SqlClient = sql ?? (await connectDatabase(databaseUrl!));
  const startedAt = new Date().toISOString();
  const apiKey = options.apiKey ?? env("OPENROUTER_API_KEY");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(30_000)])
    : AbortSignal.timeout(30_000);

  // 1. Récupération & normalisation OpenRouter (Chat & API Speech pour l'audio)
  console.log(
    "[updateModels] 1/4 Récupération du catalogue OpenRouter (chat & speech)..."
  );
  const [chatResponse, speechResponse] = await Promise.all([
    (options.fetcher ?? fetch)("https://openrouter.ai/api/v1/models", {
      headers,
      signal,
    }),
    (options.fetcher ?? fetch)(
      "https://openrouter.ai/api/v1/models?output_modalities=speech",
      { headers, signal }
    ),
  ]);
  if (!chatResponse.ok)
    throw new Error(`OpenRouter : HTTP ${chatResponse.status}`);
  if (!speechResponse.ok)
    throw new Error(`OpenRouter Speech : HTTP ${speechResponse.status}`);

  const chatJson = await chatResponse.json();
  const speechJson = await speechResponse.json();

  const chatList = Array.isArray(chatJson?.data) ? chatJson.data : [];
  const speechList = Array.isArray(speechJson?.data) ? speechJson.data : [];

  const chatModelsNormalized = chatList.length
    ? normalizeOpenRouterModels(chatList, { allowSpeech: false })
    : [];
  const speechModelsNormalized = speechList.length
    ? normalizeOpenRouterModels(speechList, { allowSpeech: true }).filter(
        (m) => m.type === "audio"
      )
    : [];

  const openrouterById = new Map<string, JsonObject>();
  for (const model of chatModelsNormalized) {
    openrouterById.set(model.id, model);
  }
  for (const model of speechModelsNormalized) {
    // Les modèles de l'API speech priment pour garantir la modalité speech/audio.
    openrouterById.set(model.id, model);
  }
  const openrouterModels = Array.from(openrouterById.values());
  if (!openrouterModels.length) {
    throw new Error(
      "OpenRouter n'a renvoyé aucun modèle texte ou speech valide."
    );
  }
  console.log(
    `[updateModels] OpenRouter : ${chatList.length} chat brut(s), ${speechList.length} speech brut(s) -> ${openrouterModels.length} modèle(s) normalisé(s) (sorties non-texte exclues).`
  );

  // 2. Récupération & normalisation CometAPI (Images)
  console.log(
    "[updateModels] 2/4 Récupération du catalogue images CometAPI..."
  );
  const cometModels = await fetchCometImageModels(
    options.cometApiKey,
    options.fetcher ?? fetch,
    signal
  );

  // 3. Récupération & normalisation Instabox (modèles mAI cloud / Ollama)
  const shouldFetchInstabox =
    Boolean(options.maiApiKey?.trim()) ||
    (!env("VITEST") && Boolean(env("MAI_API_KEY")?.trim()));
  if (shouldFetchInstabox) {
    console.log(
      "[updateModels] 3/4 Récupération des modèles Instabox (mAI cloud)..."
    );
  } else {
    console.log(
      "[updateModels] 3/4 Instabox ignoré (MAI_API_KEY absente ou environnement de test)."
    );
  }
  const instaboxModels = shouldFetchInstabox
    ? await fetchInstaboxSyncModels(
        options.maiApiKey,
        options.fetcher ?? fetch,
        signal,
        options.instaboxBaseUrl
      )
    : [];
  if (shouldFetchInstabox) {
    console.log(
      `[updateModels] Instabox : ${instaboxModels.length} modèle(s) normalisé(s).`
    );
  }

  // 4. Fusion des catalogues (Chat, Audio, Image)
  const combinedModels = [
    ...openrouterModels,
    ...cometModels,
    ...instaboxModels,
  ];
  console.log(
    `[updateModels] 4/4 Fusion de ${combinedModels.length} modèle(s) et vérification des conflits en base...`
  );

  const stored = combinedModels.length ? await loadStoredSyncModels(db) : [];
  const conflicts = findModelConflicts(combinedModels, stored);
  if (conflicts.length) {
    console.log(
      `[updateModels] ${conflicts.length} conflit(s) détecté(s) avec la base (${stored.length} modèle(s) existant(s)), arbitrage en cours...`
    );
  }
  const resolutions = await resolveModelConflicts(
    conflicts,
    options.resolveConflict
  );

  const deletedIds = new Set(
    resolutions.filter((r) => r.choice === "delete").map((r) => r.conflict.id)
  );

  const modelsToPersist = deletedIds.size
    ? combinedModels.filter((m) => !deletedIds.has(m.id))
    : combinedModels;

  console.log(
    `[updateModels] Persistance de ${modelsToPersist.length} modèle(s) via sync_openrouter_models...`
  );
  const result = modelsToPersist.length
    ? await persistModels(db, modelsToPersist, startedAt)
    : { retired: 0, skipped: true, upserted: 0 };

  if (!result.skipped && result.upserted === 0) {
    throw new Error(
      "La synchronisation des modèles n'a mis à jour aucune entrée (upserted = 0)."
    );
  }

  if (result.skipped) {
    console.log(
      "[updateModels] Synchronisation ignorée par la base (une exécution plus récente existe déjà)."
    );
  } else {
    await applyModelConflictWrites(db, resolutions);
  }

  if (deletedIds.size) {
    console.log(
      `[updateModels] Suppression de ${deletedIds.size} modèle(s) arbitré(s) en suppression...`
    );
    for (const id of deletedIds) {
      await db`DELETE FROM openrouter_models WHERE id = ${id}`;
    }
  }

  await db`DELETE FROM openrouter_models WHERE POSITION(':batch' IN LOWER(id)) > 0`;
  await db`
    UPDATE openrouter_models
    SET "isActive" = FALSE, is_available = FALSE, updated_at = now()
    WHERE fournisseur = 'openrouter'
      AND COALESCE(type, 'chat') = 'chat'
      AND (
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(COALESCE(architecture->'output_modalities', '[]'::jsonb)) AS mod(val)
          WHERE LOWER(TRIM(mod.val)) <> 'text'
        )
        OR (
          COALESCE(architecture->>'modality', '') LIKE '%->%'
          AND LOWER(SPLIT_PART(architecture->>'modality', '->', 2)) <> 'text'
        )
      )
  `;
  await db`
    UPDATE openrouter_models
    SET "isActive" = FALSE, is_available = FALSE, updated_at = now()
    WHERE LOWER(split_part(id, ':', 1)) IN (
      'google/gemini-4-carbon',
      'google/gemini-4-neon',
      'google/gemini-4-hydrogen'
    )
  `;
  invalidateModelCatalog(db);
  console.log("[updateModels] Cache du catalogue invalidé.");

  const chatCount = combinedModels.filter((m) => m.type === "chat").length;
  const audioCount = combinedModels.filter((m) => m.type === "audio").length;
  const imageCount = combinedModels.filter((m) => m.type === "image").length;
  const orCount = combinedModels.filter(
    (m) => m.fournisseur === "openrouter"
  ).length;
  const cometCount = combinedModels.filter(
    (m) => m.fournisseur === "cometapi"
  ).length;
  const instaboxCount = combinedModels.filter(
    (m) => m.fournisseur === "mai-api"
  ).length;

  console.log(
    `[updateModels] ${result.upserted} modèle(s) synchronisé(s), ${result.retired} archivé(s) (Chat: ${chatCount}, Audio: ${audioCount}, Image: ${imageCount}). Fournisseurs : OpenRouter (${orCount}), CometAPI (${cometCount}), Instabox (${instaboxCount}). Durée : ${Date.now() - startedMs} ms.`
  );
  if (conflicts.length) {
    const kept = resolutions.filter((r) => r.choice === "database").length;
    const upstream = resolutions.filter((r) => r.choice === "upstream").length;
    const deleted = deletedIds.size;
    const details = [
      `${kept} conservé(s) en base de données`,
      `${upstream} pris depuis l'amont`,
    ];
    if (deleted) details.push(`${deleted} supprimé(s)`);
    console.log(
      `[updateModels] ${conflicts.length} conflit(s) base de données/amont : ${details.join(", ")}.`
    );
  }

  const targetAppUrl = (env("APP_URL") || env("NEXT_PUBLIC_APP_URL") || "")
    .trim()
    .replace(/\/+$/, "");
  const cronSecret = env("CRON_SECRET")?.trim();
  if (targetAppUrl && cronSecret) {
    try {
      const revalidateRes = await (options.fetcher ?? fetch)(
        `${targetAppUrl}/api/admin/cache/revalidate`,
        {
          body: JSON.stringify({ tags: ["models"] }),
          headers: {
            Authorization: `Bearer ${cronSecret}`,
            "Content-Type": "application/json",
          },
          method: "POST",
          signal: AbortSignal.timeout(5000),
        }
      );
      console.log(
        `[updateModels] Revalidation Next.js (/api/admin/cache/revalidate) : HTTP ${revalidateRes.status}.`
      );
    } catch (err) {
      console.warn(
        "[updateModels] Invalidation du cache /api/admin/cache/revalidate ignorée :",
        err instanceof Error ? err.message : err
      );
    }
  }

  return {
    ...result,
    audioCount,
    chatCount,
    cometCount,
    conflicts: conflicts.length,
    conflictsDeleted: deletedIds.size,
    conflictsKeptInDatabase: resolutions.filter((r) => r.choice === "database")
      .length,
    conflictsTakenFromUpstream: resolutions.filter(
      (r) => r.choice === "upstream"
    ).length,
    imageCount,
    instaboxCount,
    openrouterCount: orCount,
    total: combinedModels.length,
  };
}

async function persistModels(
  sql: SqlClient,
  models: JsonObject[],
  startedAt: string
) {
  const rows = await sql`
    SELECT * FROM sync_openrouter_models(${JSON.stringify(
      models
    )}::jsonb, ${startedAt}::timestamptz)
  `;
  if (!rows[0])
    throw new Error("La synchronisation n'a retourné aucun résultat.");
  return rows[0] as { upserted: number; retired: number; skipped: boolean };
}

async function loadStoredSyncModels(
  sql: SqlClient
): Promise<StoredSyncModel[]> {
  return (await sql`
    SELECT id, model_number, name, description, context_length,
      max_output_tokens, architecture, pricing, supported_parameters,
      type, provider, fournisseur, upstream, overrides
    FROM openrouter_models
  `) as StoredSyncModel[];
}

// Point d'entrée programmatique de synchronisation du catalogue.
export default async function runModelSync() {
  return await updateModels();
}

async function runFromCli() {
  console.log(
    "[updateModels] Chargement des variables d'environnement locales (.env / .env.local)..."
  );
  const { loadLocalEnv } = await import("./cli-env.ts");
  loadLocalEnv();
  console.log("[updateModels] Lancement de la synchronisation locale...");
  await runModelSync();
  console.log("[updateModels] Synchronisation locale terminée.");
}

const invokedFile = process.argv[1];
if (
  typeof import.meta.url === "string" &&
  import.meta.url.startsWith("file:") &&
  invokedFile &&
  path.resolve(invokedFile) === fileURLToPath(import.meta.url)
) {
  runFromCli().catch((error) => {
    console.error(
      "[updateModels] Échec :",
      error instanceof Error ? error.message : error
    );
    process.exitCode = 1;
  });
}
