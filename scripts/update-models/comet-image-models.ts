import { asJsonObject, type JsonObject, readEnv } from "./shared";

// Modèles d'images de repli et récupération du catalogue CometAPI.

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
  const cometKey = (apiKey ?? readEnv("COMET_API_KEY"))?.trim();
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
    const json = asJsonObject(await res.json());
    const rawList = Array.isArray(json.data)
      ? json.data
      : Array.isArray(json.models)
        ? json.models
        : [];
    if (!rawList.length) {
      console.warn(
        "[CometAPI] Liste vide renvoyée par l'API, utilisation des modèles de repli."
      );
      return FALLBACK_COMET_IMAGE_MODELS;
    }

    const imageModels = rawList.filter((entry) => {
      const m = asJsonObject(entry);
      if (!m.id) return false;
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

    for (const entry of imageModels) {
      const m = asJsonObject(entry);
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
        pricing: asJsonObject(m.pricing),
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
  } catch (err: unknown) {
    console.warn(
      "[CometAPI] Échec fetch modèles :",
      err instanceof Error ? err.message : err
    );
    return FALLBACK_COMET_IMAGE_MODELS;
  }
}
