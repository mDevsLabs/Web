export type ModelInfo = {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  parameters?: string;
  vision: boolean;
  context: string;
  releaseDate: string;
  bannerImage: string;
  squareImage: string;
  /**
   * Identifiant YouTube de la vidéo de présentation du modèle. La lecture passe
   * par un iframe d'embed YouTube : aucun fichier vidéo n'est stocké ni servi
   * depuis `public/` (les fichiers locaux pesaient plus de 140 Mo par modèle et
   * alourdissaient à la fois le dépôt et le chargement de la page).
   */
  introVideoId?: string;
  /** Tag Ollama du modèle local (`ollama run …`). */
  ollamaTag?: string;
  /**
   * Dépôt Hugging Face correspondant. Distinct d'`ollamaTag` : les deux registries
   * ne publient pas les mêmes dépôts, et la commande `hf download` doit viser le
   * bon. Par défaut, le dépôt Ollama.
   */
  huggingFaceTag?: string;
  /** Modèle servi dans le cloud via l'API mAI (pas d'exécution locale). */
  cloud?: boolean;
  /** Disponibilité cloud en complément du local (`free` ou `paid`). */
  cloudAccess?: "free" | "paid";
  /** Alias d'appel de l'API mAI (ex: "mai-3-omni"). */
  apiAlias?: string;
  /** Sortie maximale de tokens (modèles cloud). */
  maxOutput?: string;
  readmeContent?: string;
};

export const modelsData: Omit<ModelInfo, "readmeContent">[] = [
  // ─── Série mAI-3 (nouvelle génération Cloud & Open Source) ───────────────
  {
    apiAlias: "mai-3-opal",
    badge: "Cloud • Vision • Tools • 1M",
    bannerImage: "/site/mai-3-opal/icon.webp",
    cloud: true,
    cloudAccess: "paid",
    context: "1M",
    id: "mai-3-opal",
    maxOutput: "128K",
    name: "mAI-3-Opal",
    releaseDate: "01/2027",
    squareImage: "/site/mai-3-opal/icon.webp",
    tagline:
      "Fleuron de la génération mAI-3 pour le raisonnement approfondi, l'ingénierie logicielle agentique et l'analyse spatiale.",
    vision: true,
  },
  {
    apiAlias: "mai-3-apex",
    badge: "Cloud • Vision • Tools • 1M",
    bannerImage: "/site/mai-3-apex/icon.webp",
    cloud: true,
    cloudAccess: "paid",
    context: "1M",
    id: "mai-3-apex",
    maxOutput: "128K",
    name: "mAI-3-Apex",
    releaseDate: "01/2027",
    squareImage: "/site/mai-3-apex/icon.webp",
    tagline:
      "Haute performance en code agentique et raisonnement au meilleur rapport qualité/prix.",
    vision: true,
  },
  {
    apiAlias: "mai-3-omni",
    badge: "Cloud • Gratuit • Vision • Tools • 1M",
    bannerImage: "/site/mai-3-omni/icon.webp",
    cloud: true,
    cloudAccess: "free",
    context: "1M",
    id: "mai-3-omni",
    maxOutput: "128K",
    name: "mAI-3-Omni",
    releaseDate: "01/2027",
    squareImage: "/site/mai-3-omni/icon.webp",
    tagline:
      "Modèle cloud rapide et gratuit pour le quotidien, la réflexion légère, les documents et les outils.",
    vision: true,
  },
  {
    apiAlias: "mAI-3-OSS",
    badge: "4B • Vision • Tools • 256K",
    bannerImage: "/site/mai-3-oss/mAI-3-OSS.webp",
    cloudAccess: "paid",
    context: "256K",
    huggingFaceTag: "mDevsLabs/mAI-3-OSS",
    id: "mai-3-oss",
    maxOutput: "32K",
    name: "mAI-3-OSS",
    ollamaTag: "mDevsLabs/mAI-3-OSS",
    parameters: "4B",
    releaseDate: "01/2027",
    squareImage: "/site/mai-3-oss/mAI-3-OSS.webp",
    tagline:
      "Modèle open source 4B pour la réflexion légère et les tâches moyennes (local et cloud mAI Plus/Pro/Max).",
    vision: true,
  },
  {
    apiAlias: "mAI-3-Coder-OSS",
    badge: "4B • Code • Vision • Tools • 256K",
    bannerImage: "/site/mai-3-oss/mAI-3-OSS-Coder.webp",
    cloudAccess: "paid",
    context: "256K",
    huggingFaceTag: "mDevsLabs/mAI-3-Coder-OSS",
    id: "mai-3-coder-oss",
    maxOutput: "32K",
    name: "mAI-3-Coder-OSS",
    ollamaTag: "mDevsLabs/mAI-3-Coder-OSS",
    parameters: "4B",
    releaseDate: "01/2027",
    squareImage: "/site/mai-3-oss/mAI-3-OSS-Coder.webp",
    tagline:
      "Modèle open source spécialisé code 4B multi-langages (local et cloud mAI Plus/Pro/Max).",
    vision: true,
  },
  {
    apiAlias: "mAI-3-Omni-OSS",
    badge: "2B • Gratuit • Vision • Tools • 256K",
    bannerImage: "/site/mai-3-omni/icon.webp",
    cloudAccess: "free",
    context: "256K",
    huggingFaceTag: "mDevsLabs/mAI-3-Omni-OSS",
    id: "mai-3-omni-oss",
    maxOutput: "32K",
    name: "mAI-3-Omni-OSS",
    ollamaTag: "mDevsLabs/mAI-3-Omni-OSS",
    parameters: "2B",
    releaseDate: "01/2027",
    squareImage: "/site/mai-3-omni/icon.webp",
    tagline:
      "Modèle open source compact 2B pour la vitesse et le quotidien (local et cloud gratuit mAI).",
    vision: true,
  },
  // ─── Série mAI-2.5 (génération cloud) ───────────────────────────────────────
  {
    apiAlias: "mai-2.5-opal",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2.5-opal/icon.webp",
    cloud: true,
    context: "1M",
    id: "mai-2.5-opal",
    maxOutput: "384K",
    name: "mAI-2.5-Opal",
    releaseDate: "12/2026",
    squareImage: "/site/mai-2.5-opal/icon.webp",
    tagline:
      "Modèle principal pour le raisonnement approfondi, le code et l'utilisation autonome de l'ordinateur.",
    vision: true,
  },
  {
    apiAlias: "mai-2.5-apex",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2.5-apex/icon.webp",
    cloud: true,
    context: "1M",
    id: "mai-2.5-apex",
    maxOutput: "256K",
    name: "mAI-2.5-Apex",
    releaseDate: "12/2026",
    squareImage: "/site/mai-2.5-apex/icon.webp",
    tagline:
      "Rigueur analytique absolue et haute performance pour missions critiques.",
    vision: true,
  },
  {
    apiAlias: "mai-2.5-omni",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2.5-omni/icon.webp",
    cloud: true,
    context: "1M",
    id: "mai-2.5-omni",
    maxOutput: "128K",
    name: "mAI-2.5-Omni",
    releaseDate: "12/2026",
    squareImage: "/site/mai-2.5-omni/icon.webp",
    tagline:
      "Polyvalence quotidienne, vitesse d'exécution et automatisation de bureau.",
    vision: true,
  },
  // ─── Série mAI-2 (génération cloud) ────────────────────────────────────────
  {
    apiAlias: "mai-2",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2/mai-2-169.webp",
    cloud: true,
    context: "1M",
    id: "mai-2",
    introVideoId: "C6rJKVFhXOY",
    maxOutput: "384K",
    name: "mAI-2",
    releaseDate: "25/10/2026",
    squareImage: "/site/mai-2/icon.webp",
    tagline: "Notre modèle phare, au meilleur prix.",
    vision: true,
  },
  {
    apiAlias: "mai-2-mini",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2/mai-2-169.webp",
    cloud: true,
    context: "1M",
    id: "mai-2-mini",
    introVideoId: "DTeAjTqBKJc",
    maxOutput: "128K",
    name: "mAI-2-Mini",
    releaseDate: "25/10/2026",
    squareImage: "/site/mai-2/mai-galaxy.webp",
    tagline: "Notre modèle équilibré pour les tâches du quotidien.",
    vision: true,
  },
  // ─── Série mAI-1.5 (nouvelle génération 1.5) ───────────────────────────────
  {
    badge: "4B • Vision • Tools • 256K",
    bannerImage: "/site/mai-1.5-light/mAI-1.5-Light.webp",
    cloudAccess: "free",
    context: "256K",
    id: "mai-1.5-light",
    name: "mAI-1.5-Light",
    ollamaTag: "mDevsLabs/mAI-1.5-Light",
    parameters: "4B",
    releaseDate: "28/08/2026",
    squareImage: "/site/mai-1.5-light/mAI-1.5-Light.webp",
    tagline:
      "Assistant IA rapide et multimodal (local Ollama et cloud gratuit mAI). Vision intégrée, raisonnement et outils (4B).",
    vision: true,
  },
  {
    badge: "9B • Vision • Tools • 256K",
    bannerImage: "/site/mai-1.5-apex/mAI-1.5-Apex.webp",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.5-apex",
    name: "mAI-1.5-Apex",
    ollamaTag: "mDevsLabs/mAI-1.5-Apex",
    parameters: "9B",
    releaseDate: "28/08/2026",
    squareImage: "/site/mai-1.5-apex/mAI-1.5-Apex.webp",
    tagline:
      "Modèle avancé de la série mAI-1.5 (local Ollama et cloud mAI Plus, Pro, Max). Vision multimodale, raisonnement et outils (9B).",
    vision: true,
  },
  {
    badge: "27B • Vision • Tools • 256K",
    bannerImage: "/site/mai-1.5-opal/mAI-1.5-Opal.webp",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.5-opal",
    name: "mAI-1.5-Opal",
    ollamaTag: "mDevsLabs/mAI-1.5-Opal",
    parameters: "27B",
    releaseDate: "28/08/2026",
    squareImage: "/site/mai-1.5-opal/mAI-1.5-Opal.webp",
    tagline:
      "Bon équilibre entre vitesse et capacité d'analyse (local Ollama et cloud mAI Plus, Pro, Max). Multimodal 27B avec vision, raisonnement et outils.",
    vision: true,
  },
  // ─── Série mAI-1.2 (génération 1.2) ───────────────────────────────────
  {
    badge: "3B • Vision • 256K",
    bannerImage: "/site/mai-1.2-light/mai-1.2-light.webp",
    cloudAccess: "free",
    context: "256K",
    id: "mai-1.2-light",
    name: "mAI-1.2-Light",
    ollamaTag: "mDevsLabs/mAI-1.2-Light",
    parameters: "3B",
    releaseDate: "22/07/2026",
    squareImage: "/site/mai-1.2-light/mai-1.2-light.webp",
    tagline:
      "Assistant IA léger et multimodal (local Ollama et cloud gratuit mAI). Rapidité et vision intégrée.",
    vision: true,
  },
  {
    badge: "9B • Vision • 256K",
    bannerImage: "/site/mai-1.2-apex/mai-1.2-apex.webp",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.2-apex",
    name: "mAI-1.2-Apex",
    ollamaTag: "mDevsLabs/mAI-1.2-Apex",
    parameters: "9B",
    releaseDate: "22/07/2026",
    squareImage: "/site/mai-1.2-apex/mai-1.2-apex.webp",
    tagline:
      "Modèle avancé de la série mAI-1.2 (local Ollama et cloud mAI Plus, Pro, Max). Vision multimodale et raisonnement approfondi.",
    vision: true,
  },
  {
    badge: "33B • 256K",
    bannerImage: "/site/mai-1.2-opal/mai-1.2-opal.webp",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.2-opal",
    name: "mAI-1.2-Opal",
    ollamaTag: "mDevsLabs/mAI-1.2-Opal",
    parameters: "33B",
    releaseDate: "22/07/2026",
    squareImage: "/site/mai-1.2-opal/mai-1.2-opal.webp",
    tagline:
      "Modèle équilibré entre rapidité et capacité d'analyse (local Ollama et cloud mAI Plus, Pro, Max).",
    vision: false,
  },
  // ─── Série mAI-1 (première génération) ────────────────────────────────────
  {
    badge: "12B • Multimodal • 256K",
    bannerImage: "/site/mai-1/mai-1.webp",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1",
    name: "mAI-1",
    ollamaTag: "mDevsLabs/mAI-1",
    parameters: "12B",
    releaseDate: "11/07/2026",
    squareImage: "/site/mai-1/mai-1-carre.webp",
    tagline:
      "Assistant IA multimodal de 12B paramètres (local Ollama et cloud mAI Plus, Pro, Max).",
    vision: true,
  },
  {
    badge: "3B • Ultra Rapide • 128K",
    bannerImage: "/site/mai-1-light/mai-1-light.webp",
    cloudAccess: "free",
    context: "128K",
    id: "mai-1-light",
    name: "mAI-1-Light",
    ollamaTag: "mDevsLabs/mAI-1-Light",
    parameters: "3B",
    releaseDate: "11/07/2026",
    squareImage: "/site/mai-1-light/mai-1-light-carre.webp",
    tagline:
      "Assistant IA léger et rapide de 3B paramètres, exécutable en local ou gratuitement dans le cloud mAI.",
    vision: false,
  },
];
