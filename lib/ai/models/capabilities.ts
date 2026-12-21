import { FALLBACK_MODELS } from "./catalog";
import type { ChatModel, ModelCapabilities } from "./types";

export function readSupportedParameters(
  modelInput: string | Partial<ChatModel> | null | undefined
): string[] {
  const model: Partial<ChatModel> =
    typeof modelInput === "string" ? { id: modelInput } : modelInput || {};
  const rawSupportedParams =
    model.supported_parameters || (model as any)?.supported_parameters || [];
  return Array.isArray(rawSupportedParams)
    ? rawSupportedParams
        .filter(
          (parameter): parameter is string => typeof parameter === "string"
        )
        .map((parameter) => parameter.trim().toLowerCase())
        .filter(Boolean)
    : [];
}

export function getModelCapabilities(
  modelInput: string | Partial<ChatModel> | any
): ModelCapabilities {
  const model: Partial<ChatModel> =
    typeof modelInput === "string" ? { id: modelInput } : modelInput || {};
  const modelId = model.id || "";
  const lower = modelId.toLowerCase();

  const inputModalities: string[] =
    model.architecture?.input_modalities ||
    (model as any)?.input_modalities ||
    [];
  const modality = (
    model.architecture?.modality ||
    (model as any)?.modality ||
    ""
  ).toLowerCase();
  const supportedParams = readSupportedParameters(model);

  const hasArchitecture = inputModalities.length > 0 || modality.length > 0;

  // 1. Détection prise en charge images (stricte si architecture fournie)
  const hasImageModal =
    inputModalities.includes("image") ||
    modality.includes("image") ||
    modality.includes("multimodal");

  // 2. Détection prise en charge fichiers (documents, pdf, code, etc.)
  const hasFileModal =
    inputModalities.includes("file") ||
    inputModalities.includes("document") ||
    inputModalities.includes("pdf") ||
    modality.includes("file") ||
    modality.includes("document");

  // Heuristique de secours par nom de modèle si aucune métadonnée n'est fournie par l'API
  // Restreinte aux familles dont la capacité vision est documentée publiquement
  const isVisionHeuristic =
    lower.includes("gemini") ||
    lower.includes("gpt-4o") ||
    lower.includes("gpt-4-turbo") ||
    lower.includes("gpt-4-vision") ||
    lower.includes("claude-3") ||
    lower.includes("claude-4") ||
    lower.includes("pixtral") ||
    lower.includes("qwen-vl") ||
    lower.includes("qwen2-vl") ||
    lower.includes("vision") ||
    lower.includes("multimodal") ||
    lower.includes("mdevslabs/mai") ||
    lower.includes("mai-3") ||
    lower.includes("mai-1.5") ||
    lower === "mai-1" ||
    lower === "mai-1.2-light" ||
    lower === "mai-1.2-apex";

  let isImage: boolean;
  let isFile: boolean;

  if (hasArchitecture) {
    // Architecture présente -> on s'y fie strictement, pas de heuristique
    isImage = hasImageModal;
    isFile = hasFileModal;
    // Certains fournisseurs exposent "image" mais acceptent aussi les PDF comme file
    // On ne propage image->file que si file explicit, sinon file reste false
  } else {
    // Pas d'architecture -> heuristique restreinte
    isImage = isVisionHeuristic;
    isFile = isVisionHeuristic;
  }

  const isVision = isImage || isFile;

  // 3. Détection des outils supportés
  const isTools =
    supportedParams.length > 0
      ? supportedParams.includes("tools") ||
        supportedParams.includes("function_calling")
      : (lower.includes("gemini") ||
          lower.includes("gpt-4") ||
          lower.includes("gpt-3.5") ||
          lower.includes("claude") ||
          lower.includes("llama-3.3") ||
          lower.includes("llama-3.1") ||
          lower.includes("qwen-2.5") ||
          lower.includes("mistral") ||
          lower.includes("apex") ||
          lower.includes("opal") ||
          lower.includes("light")) &&
        !/^(?:mdevslabs\/)?mai-1(?:-light)?$/.test(lower);

  // 4. Détection du raisonnement (Reasoning / Thinking)
  //
  // L'objet `reasoning` du catalogue est la source de vérité : il dit ce que le
  // modèle sait faire, pas ce que son nom laisse deviner. `supported_parameters`
  // sert de repli pour les entrées de catalogue qui ne le portent pas encore,
  // et les heuristiques par nom uniquement en dernier recours (catalogue de
  // repli, où aucun metadata n'est disponible).
  const declaredReasoning =
    typeof model === "object" && model ? model.reasoning : null;
  const isReasoning = declaredReasoning
    ? true
    : supportedParams.length > 0 &&
        (supportedParams.includes("thinking") ||
          supportedParams.includes("reasoning") ||
          supportedParams.includes("reasoning_effort") ||
          supportedParams.includes("include_reasoning"))
      ? true
      : lower.includes("r1") ||
        lower.includes("o1") ||
        lower.includes("o3") ||
        lower.includes("reasoning") ||
        lower.includes("thinking") ||
        lower.includes("qwq");

  return {
    file: isFile,
    image: isImage,
    reasoning: isReasoning,
    tools: isTools,
    vision: isVision,
  };
}

/**
 * Sortie maximale quand le catalogue embarqué ne la connaît pas.
 *
 * Assez large pour qu'une réflexion ne mange pas la réponse visible : sur les
 * modèles à raisonnement, `max_tokens` compte aussi les jetons de réflexion.
 * Omettre la limite laisse certains fournisseurs s'arrêter au milieu d'un mot.
 */
export const UNKNOWN_MODEL_MAX_OUTPUT = 32_768;

export function resolveModelMaxOutput(
  modelId: string,
  models: ReadonlyArray<{ id: string; maxOutput?: number }> = FALLBACK_MODELS
): number {
  const declared = models.find((model) => model.id === modelId)?.maxOutput;
  if (
    typeof declared === "number" &&
    Number.isSafeInteger(declared) &&
    declared > 0
  ) {
    return declared;
  }
  return UNKNOWN_MODEL_MAX_OUTPUT;
}
