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
  /** Disponibilité cloud hybride sur Instabox en complément du local (`free` ou `paid`). */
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
    bannerImage: "/site/mai-3-opal/mAI-3-Opal.png",
    cloud: true,
    cloudAccess: "paid",
    context: "1M",
    id: "mai-3-opal",
    maxOutput: "256K",
    name: "mAI-3-Opal",
    releaseDate: "15/12/2026",
    squareImage: "/site/mai-3-opal/icon.png",
    tagline:
      "Le fleuron de la génération mAI-3 pour les tâches complexes et un raisonnement puissant.",
    vision: true,
  },
  {
    apiAlias: "mai-3-apex",
    badge: "Cloud • Vision • Tools • 1M",
    bannerImage: "/site/mai-3-apex/mAI-3-Apex.png",
    cloud: true,
    cloudAccess: "paid",
    context: "1M",
    id: "mai-3-apex",
    maxOutput: "256K",
    name: "mAI-3-Apex",
    releaseDate: "15/12/2026",
    squareImage: "/site/mai-3-apex/icon.png",
    tagline:
      "L'intelligence de pointe à bas coût, au meilleur rapport qualité/prix.",
    vision: true,
  },
  {
    apiAlias: "mai-3-omni",
    badge: "Cloud • Gratuit • Vision • Tools • 1M",
    bannerImage: "/site/mai-3-omni/mAI-3-Omni.png",
    cloud: true,
    cloudAccess: "free",
    context: "1M",
    id: "mai-3-omni",
    maxOutput: "128K",
    name: "mAI-3-Omni",
    releaseDate: "15/12/2026",
    squareImage: "/site/mai-3-omni/icon.png",
    tagline:
      "Modèle cloud agile pour le quotidien et une réflexion légère, avec vision et outils.",
    vision: true,
  },
  {
    apiAlias: "mAI-3-OSS",
    badge: "4B • Vision • Tools • 256K",
    bannerImage: "/site/mai-3-oss/mAI-3-OSS.png",
    cloudAccess: "paid",
    context: "256K",
    huggingFaceTag: "mDevsLabs/mAI-3-OSS",
    id: "mai-3-oss",
    maxOutput: "32K",
    name: "mAI-3-OSS",
    ollamaTag: "mDevsLabs/mAI-3-OSS",
    parameters: "4B",
    releaseDate: "15/12/2026",
    squareImage: "/site/mai-3-oss/mAI-3-OSS.png",
    tagline:
      "Modèle open source 4B pour la réflexion légère et les tâches moyennes (local et cloud mAI Plus/Pro/Max).",
    vision: true,
  },
  {
    apiAlias: "mAI-3-Coder-OSS",
    badge: "4B • Code • Vision • Tools • 256K",
    bannerImage: "/site/mai-3-oss/mAI-3-OSS-Coder.png",
    cloudAccess: "paid",
    context: "256K",
    huggingFaceTag: "mDevsLabs/mAI-3-Coder-OSS",
    id: "mai-3-coder-oss",
    maxOutput: "32K",
    name: "mAI-3-Coder-OSS",
    ollamaTag: "mDevsLabs/mAI-3-Coder-OSS",
    parameters: "4B",
    releaseDate: "15/12/2026",
    squareImage: "/site/mai-3-oss/mAI-3-OSS-Coder.png",
    tagline:
      "Modèle open source spécialisé code 4B multi-langages (local et cloud mAI Plus/Pro/Max).",
    vision: true,
  },
  {
    apiAlias: "mAI-3-Omni-OSS",
    badge: "2B • Gratuit • Vision • Tools • 256K",
    bannerImage: "/site/mai-3-oss/mAI-3-OSS-Omni.png",
    cloudAccess: "free",
    context: "256K",
    huggingFaceTag: "mDevsLabs/mAI-3-Omni-OSS",
    id: "mai-3-omni-oss",
    maxOutput: "32K",
    name: "mAI-3-Omni-OSS",
    ollamaTag: "mDevsLabs/mAI-3-Omni-OSS",
    parameters: "2B",
    releaseDate: "15/12/2026",
    squareImage: "/site/mai-3-oss/mAI-3-OSS-Omni.png",
    tagline:
      "Modèle open source compact 2B pour la vitesse et le quotidien (local et cloud gratuit mAI).",
    vision: true,
  },
  // ─── Série mAI-2.5 (génération cloud) ───────────────────────────────────────
  {
    apiAlias: "mai-2.5-opal",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2.5-opal/mAI-2.5-Opal.png",
    cloud: true,
    context: "1M",
    id: "mai-2.5-opal",
    maxOutput: "384K",
    name: "mAI-2.5-Opal",
    releaseDate: "12/2026",
    squareImage: "/site/mai-2.5-opal/icon.png",
    tagline:
      "Le fleuron de l'intelligence cognitive, du code et du computer use.",
    vision: true,
  },
  {
    apiAlias: "mai-2.5-apex",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2.5-apex/mAI-2.5-Apex.png",
    cloud: true,
    context: "1M",
    id: "mai-2.5-apex",
    maxOutput: "256K",
    name: "mAI-2.5-Apex",
    releaseDate: "12/2026",
    squareImage: "/site/mai-2.5-apex/icon.png",
    tagline:
      "Rigueur analytique absolue et haute performance pour missions critiques.",
    vision: true,
  },
  {
    apiAlias: "mai-2.5-omni",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2.5-omni/mAI-2.5-Omni.png",
    cloud: true,
    context: "1M",
    id: "mai-2.5-omni",
    maxOutput: "128K",
    name: "mAI-2.5-Omni",
    releaseDate: "12/2026",
    squareImage: "/site/mai-2.5-omni/icon.png",
    tagline:
      "Polyvalence quotidienne, vitesse d'exécution et automatisation de bureau.",
    vision: true,
  },
  // ─── Série mAI-2 (génération cloud) ────────────────────────────────────────
  {
    apiAlias: "mai-2",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2/mai-2-169.png",
    cloud: true,
    context: "1M",
    id: "mai-2",
    introVideoId: "C6rJKVFhXOY",
    maxOutput: "384K",
    name: "mAI-2",
    releaseDate: "25/10/2026",
    squareImage: "/site/mai-2/icon.png",
    tagline: "Notre modèle phare, au meilleur prix.",
    vision: true,
  },
  {
    apiAlias: "mai-2-mini",
    badge: "Cloud • Texte + images • 1M",
    bannerImage: "/site/mai-2/mai-2-169.png",
    cloud: true,
    context: "1M",
    id: "mai-2-mini",
    introVideoId: "DTeAjTqBKJc",
    maxOutput: "128K",
    name: "mAI-2-Mini",
    releaseDate: "25/10/2026",
    squareImage: "/site/mai-2/mai-galaxy.png",
    tagline: "Notre modèle équilibré pour les tâches du quotidien.",
    vision: true,
  },
  // ─── Série mAI-1.5 (nouvelle génération 1.5) ───────────────────────────────
  {
    badge: "4B • Vision • Tools • 256K",
    bannerImage: "/site/mai-1.5-light/mAI-1.5-Light.png",
    cloudAccess: "free",
    context: "256K",
    id: "mai-1.5-light",
    name: "mAI-1.5-Light",
    ollamaTag: "mDevsLabs/mAI-1.5-Light",
    parameters: "4B",
    releaseDate: "28/08/2026",
    squareImage: "/site/mai-1.5-light/mAI-1.5-Light.png",
    tagline:
      "Assistant IA ultra-rapide et multimodal (local Ollama et cloud gratuit Instabox). Vision intégrée, thinking & tools (4B).",
    vision: true,
  },
  {
    badge: "9B • Vision • Tools • 256K",
    bannerImage: "/site/mai-1.5-apex/mAI-1.5-Apex.png",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.5-apex",
    name: "mAI-1.5-Apex",
    ollamaTag: "mDevsLabs/mAI-1.5-Apex",
    parameters: "9B",
    releaseDate: "28/08/2026",
    squareImage: "/site/mai-1.5-apex/mAI-1.5-Apex.png",
    tagline:
      "Le haut de gamme de la famille mAI (local Ollama et cloud Instabox Plus, Pro, Max). Puissance maximale, vision multimodale, thinking & tools (9B).",
    vision: true,
  },
  {
    badge: "27B • Vision • Tools • 256K",
    bannerImage: "/site/mai-1.5-opal/mAI-1.5-Opal.png",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.5-opal",
    name: "mAI-1.5-Opal",
    ollamaTag: "mDevsLabs/mAI-1.5-Opal",
    parameters: "27B",
    releaseDate: "28/08/2026",
    squareImage: "/site/mai-1.5-opal/mAI-1.5-Opal.png",
    tagline:
      "L'équilibre parfait entre vitesse et intelligence élevée (local Ollama et cloud Instabox Plus, Pro, Max). Multimodal 27B avec vision, thinking & tools.",
    vision: true,
  },
  // ─── Série mAI-1.2 (génération 1.2) ───────────────────────────────────
  {
    badge: "3B • Vision • 256K",
    bannerImage: "/site/mai-1.2-light/mai-1.2-light.png",
    cloudAccess: "free",
    context: "256K",
    id: "mai-1.2-light",
    name: "mAI-1.2-Light",
    ollamaTag: "mDevsLabs/mAI-1.2-Light",
    parameters: "3B",
    releaseDate: "22/07/2026",
    squareImage: "/site/mai-1.2-light/mai-1.2-light.png",
    tagline:
      "Assistant IA ultra-rapide et multimodal (local Ollama et cloud gratuit Instabox). Légèreté maximale et vision intégrée.",
    vision: true,
  },
  {
    badge: "9B • Vision • 256K",
    bannerImage: "/site/mai-1.2-apex/mai-1.2-apex.png",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.2-apex",
    name: "mAI-1.2-Apex",
    ollamaTag: "mDevsLabs/mAI-1.2-Apex",
    parameters: "9B",
    releaseDate: "22/07/2026",
    squareImage: "/site/mai-1.2-apex/mai-1.2-apex.png",
    tagline:
      "Le top tier de la famille mAI (local Ollama et cloud Instabox Plus, Pro, Max). Vision multimodale et raisonnement avancé.",
    vision: true,
  },
  {
    badge: "33B • 256K",
    bannerImage: "/site/mai-1.2-opal/mai-1.2-opal.png",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1.2-opal",
    name: "mAI-1.2-Opal",
    ollamaTag: "mDevsLabs/mAI-1.2-Opal",
    parameters: "33B",
    releaseDate: "22/07/2026",
    squareImage: "/site/mai-1.2-opal/mai-1.2-opal.png",
    tagline:
      "Le sweet spot parfait entre rapidité et intelligence (local Ollama et cloud Instabox Plus, Pro, Max).",
    vision: false,
  },
  // ─── Série mAI-1 (première génération) ────────────────────────────────────
  {
    badge: "12B • Multimodal • 256K",
    bannerImage: "/site/mai-1/mai-1.png",
    cloudAccess: "paid",
    context: "256K",
    id: "mai-1",
    name: "mAI-1",
    ollamaTag: "mDevsLabs/mAI-1",
    parameters: "12B",
    releaseDate: "11/07/2026",
    squareImage: "/site/mai-1/mai-1-carre.png",
    tagline:
      "Assistant IA multimodal puissant de 12B paramètres (local Ollama et cloud Instabox Plus, Pro, Max).",
    vision: true,
  },
  {
    badge: "3B • Ultra Rapide • 128K",
    bannerImage: "/site/mai-1-light/mai-1-light.png",
    cloudAccess: "free",
    context: "128K",
    id: "mai-1-light",
    name: "mAI-1-Light",
    ollamaTag: "mDevsLabs/mAI-1-Light",
    parameters: "3B",
    releaseDate: "11/07/2026",
    squareImage: "/site/mai-1-light/mai-1-light-carre.png",
    tagline:
      "Assistant IA ultraléger et rapide de 3B paramètres, exécutable en local ou gratuitement dans le cloud sur Instabox.",
    vision: false,
  },
];
