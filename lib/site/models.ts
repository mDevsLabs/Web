import fs from "node:fs";
import path from "node:path";
import { getSiteContentManifest } from "./content-manifest";
import { maiModelsList } from "./mai-models";
import { type ModelInfo, modelsData } from "./models-data";

export type { ModelInfo };
export { modelsData };

// À la racine Next.js, les fiches modèles vivent dans `lib/content/site/`.
// Le repli relatif au module évite au traceur Next d'embarquer `./docs/` racine.
const docsDirectory = path.join(process.cwd(), "lib", "content", "site");

// Cache mémoire de processus : les fiches modèles sont figées au build et ne
// changent pas entre deux requêtes (évite `fs.readFileSync` répétés sur Fluid CPU).
const readmeCache = new Map<string, string>();
let cachedModels: ModelInfo[] | null = null;
const cachedModelsById = new Map<string, ModelInfo>();

function readReadme(modelId: string): string {
  const cached = readmeCache.get(modelId);
  if (cached !== undefined) return cached;
  const manifest = getSiteContentManifest();
  if (manifest && modelId in manifest.modelReadmes) {
    const precompiled = manifest.modelReadmes[modelId] ?? "";
    readmeCache.set(modelId, precompiled);
    return precompiled;
  }
  try {
    const readmePath = path.join(docsDirectory, modelId, "README.md");
    const content = fs.existsSync(readmePath)
      ? fs.readFileSync(readmePath, "utf8")
      : "";
    readmeCache.set(modelId, content);
    return content;
  } catch {
    readmeCache.set(modelId, "");
    return "";
  }
}

/**
 * Le dépôt Hugging Face vit dans le catalogue API (`lib/mai-models.ts`), qui est
 * la seule source qui distingue les deux registries. Le renseigner ici évite de le
 * dupliquer dans `models-data.ts` et garantit que la commande `hf download` vise
 * bien le dépôt Hugging Face et non le tag Ollama.
 */
function resolveHuggingFaceTag(model: ModelInfo): string | undefined {
  if (model.huggingFaceTag) return model.huggingFaceTag;
  const apiModel = maiModelsList.find((entry) => entry.id === model.id);
  return apiModel?.huggingFaceTag ?? model.ollamaTag;
}

export function getModels(): ModelInfo[] {
  if (cachedModels) return cachedModels;
  cachedModels = modelsData.map((model) => {
    const resolved: ModelInfo = {
      ...model,
      huggingFaceTag: resolveHuggingFaceTag(model),
      readmeContent: readReadme(model.id),
    };
    cachedModelsById.set(model.id, resolved);
    return resolved;
  });
  return cachedModels;
}

export function getModelById(id: string): ModelInfo | null {
  const cached = cachedModelsById.get(id);
  if (cached) return cached;
  const model = modelsData.find((m) => m.id === id);
  if (!model) return null;

  const resolved: ModelInfo = {
    ...model,
    huggingFaceTag: resolveHuggingFaceTag(model),
    readmeContent: readReadme(model.id),
  };
  cachedModelsById.set(id, resolved);
  return resolved;
}
