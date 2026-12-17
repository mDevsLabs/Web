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
  /** Alias d'appel de l'API mAI (ex: "mai-3-omni"). */
  apiAlias?: string;
  /** Disponibilité cloud hybride en complément du local. */
  cloudAccess?: "free" | "paid";
  /** Sortie maximale de tokens (modèles cloud). */
  maxOutput?: string;
  readmeContent?: string;
};

export const modelsData: Omit<ModelInfo, 'readmeContent'>[] = [
  // ─── Série mAI-3 (nouvelle génération Cloud & Open Source) ───────────────
  {
    id: 'mai-3-opal',
    name: 'mAI-3-Opal',
    tagline: 'Le fleuron de la génération mAI-3 pour les tâches complexes et un raisonnement puissant.',
    badge: 'Cloud • Vision • Tools • 1M',
    vision: true,
    context: '1M',
    releaseDate: '15/12/2026',
    bannerImage: '/mai-3-opal/mAI-3-Opal.png',
    squareImage: '/mai-3-opal/icon.png',
    cloud: true,
    cloudAccess: 'paid',
    apiAlias: 'mai-3-opal',
    maxOutput: '256K',
  },
  {
    id: 'mai-3-apex',
    name: 'mAI-3-Apex',
    tagline: 'L\'intelligence de pointe à bas coût, au meilleur rapport qualité/prix.',
    badge: 'Cloud • Vision • Tools • 1M',
    vision: true,
    context: '1M',
    releaseDate: '15/12/2026',
    bannerImage: '/mai-3-apex/mAI-3-Apex.png',
    squareImage: '/mai-3-apex/icon.png',
    cloud: true,
    cloudAccess: 'paid',
    apiAlias: 'mai-3-apex',
    maxOutput: '256K',
  },
  {
    id: 'mai-3-omni',
    name: 'mAI-3-Omni',
    tagline: 'Modèle cloud agile pour le quotidien et une réflexion légère, avec vision et outils.',
    badge: 'Cloud • Gratuit • Vision • Tools • 1M',
    vision: true,
    context: '1M',
    releaseDate: '15/12/2026',
    bannerImage: '/mai-3-omni/mAI-3-Omni.png',
    squareImage: '/mai-3-omni/icon.png',
    cloud: true,
    cloudAccess: 'free',
    apiAlias: 'mai-3-omni',
    maxOutput: '128K',
  },
  {
    id: 'mai-3-oss',
    name: 'mAI-3-OSS',
    tagline: 'Modèle open source 4B pour la réflexion légère et les tâches moyennes (local et cloud mAI Plus/Pro/Max).',
    badge: '4B • Vision • Tools • 256K',
    parameters: '4B',
    vision: true,
    context: '256K',
    releaseDate: '15/12/2026',
    bannerImage: '/mai-3-oss/mAI-3-OSS.png',
    squareImage: '/mai-3-oss/mAI-3-OSS.png',
    ollamaTag: 'mDevsLabs/mAI-3-OSS',
    huggingFaceTag: 'mDevsLabs/mAI-3-OSS',
    cloudAccess: 'paid',
    apiAlias: 'mAI-3-OSS',
    maxOutput: '32K',
  },
  {
    id: 'mai-3-coder-oss',
    name: 'mAI-3-Coder-OSS',
    tagline: 'Modèle open source spécialisé code 4B multi-langages (local et cloud mAI Plus/Pro/Max).',
    badge: '4B • Code • Vision • Tools • 256K',
    parameters: '4B',
    vision: true,
    context: '256K',
    releaseDate: '15/12/2026',
    bannerImage: '/mai-3-oss/mAI-3-OSS-Coder.png',
    squareImage: '/mai-3-oss/mAI-3-OSS-Coder.png',
    ollamaTag: 'mDevsLabs/mAI-3-Coder-OSS',
    huggingFaceTag: 'mDevsLabs/mAI-3-Coder-OSS',
    cloudAccess: 'paid',
    apiAlias: 'mAI-3-Coder-OSS',
    maxOutput: '32K',
  },
  {
    id: 'mai-3-omni-oss',
    name: 'mAI-3-Omni-OSS',
    tagline: 'Modèle open source compact 2B pour la vitesse et le quotidien (local et cloud gratuit mAI).',
    badge: '2B • Gratuit • Vision • Tools • 256K',
    parameters: '2B',
    vision: true,
    context: '256K',
    releaseDate: '15/12/2026',
    bannerImage: '/mai-3-oss/mAI-3-OSS-Omni.png',
    squareImage: '/mai-3-oss/mAI-3-OSS-Omni.png',
    ollamaTag: 'mDevsLabs/mAI-3-Omni-OSS',
    huggingFaceTag: 'mDevsLabs/mAI-3-Omni-OSS',
    cloudAccess: 'free',
    apiAlias: 'mAI-3-Omni-OSS',
    maxOutput: '32K',
  },
  // ─── Série mAI-2.5 (génération cloud) ───────────────────────────────────────
  {
    id: 'mai-2.5-opal',
    name: 'mAI-2.5-Opal',
    tagline: 'Le fleuron de l\'intelligence cognitive, du code et du computer use.',
    badge: 'Cloud • Texte + images • 1M',
    vision: true,
    context: '1M',
    releaseDate: '19/11/2026',
    bannerImage: '/mai-2.5-opal/mAI-2.5-Opal.png',
    squareImage: '/mai-2.5-opal/icon.png',
    cloud: true,
    apiAlias: 'mai-2.5-opal',
    maxOutput: '384K',
  },
  {
    id: 'mai-2.5-apex',
    name: 'mAI-2.5-Apex',
    tagline: 'Rigueur analytique absolue et haute performance pour missions critiques.',
    badge: 'Cloud • Texte + images • 1M',
    vision: true,
    context: '1M',
    releaseDate: '19/11/2026',
    bannerImage: '/mai-2.5-apex/mAI-2.5-Apex.png',
    squareImage: '/mai-2.5-apex/icon.png',
    cloud: true,
    apiAlias: 'mai-2.5-apex',
    maxOutput: '256K',
  },
  {
    id: 'mai-2.5-omni',
    name: 'mAI-2.5-Omni',
    tagline: 'Polyvalence quotidienne, vitesse d\'exécution et automatisation de bureau.',
    badge: 'Cloud • Texte + images • 1M',
    vision: true,
    context: '1M',
    releaseDate: '19/11/2026',
    bannerImage: '/mai-2.5-omni/mAI-2.5-Omni.png',
    squareImage: '/mai-2.5-omni/icon.png',
    cloud: true,
    apiAlias: 'mai-2.5-omni',
    maxOutput: '128K',
  },
  // ─── Série mAI-2 (génération cloud) ────────────────────────────────────────
  {
    id: 'mai-2',
    name: 'mAI-2',
    tagline: 'Our flagship model, for the best price.',
    badge: 'Cloud • Texte + images • 1M',
    vision: true,
    context: '1M',
    releaseDate: '25/10/2026',
    bannerImage: '/mai-2/mai-2-169.png',
    squareImage: '/mai-2/icon.png',
    introVideoId: 'C6rJKVFhXOY',
    cloud: true,
    apiAlias: 'mai-2',
    maxOutput: '384K',
  },
  {
    id: 'mai-2-mini',
    name: 'mAI-2-Mini',
    tagline: 'Notre modèle équilibré pour les tâches du quotidien.',
    badge: 'Cloud • Texte + images • 1M',
    vision: true,
    context: '1M',
    releaseDate: '25/10/2026',
    bannerImage: '/mai-2/mai-2-169.png',
    squareImage: '/mai-2/mai-galaxy.png',
    introVideoId: 'DTeAjTqBKJc',
    cloud: true,
    apiAlias: 'mai-2-mini',
    maxOutput: '128K',
  },
  // ─── Série mAI-1.5 (nouvelle génération 1.5) ───────────────────────────────
  {
    id: 'mai-1.5-light',
    name: 'mAI-1.5-Light',
    tagline: 'Assistant IA local ultra-rapide et multimodal. Vision intégrée, thinking & tools (4B).',
    badge: '4B • Vision • Tools • 256K',
    parameters: '4B',
    vision: true,
    context: '256K',
    releaseDate: '28/08/2026',
    bannerImage: '/mai-1.5-light/mAI-1.5-Light.png',
    squareImage: '/mai-1.5-light/mAI-1.5-Light.png',
    ollamaTag: 'mDevsLabs/mAI-1.5-Light',
  },
  {
    id: 'mai-1.5-apex',
    name: 'mAI-1.5-Apex',
    tagline: 'Le haut de gamme de la famille mAI. Puissance maximale, vision multimodale, thinking & tools (9B).',
    badge: '9B • Vision • Tools • 256K',
    parameters: '9B',
    vision: true,
    context: '256K',
    releaseDate: '28/08/2026',
    bannerImage: '/mai-1.5-apex/mAI-1.5-Apex.png',
    squareImage: '/mai-1.5-apex/mAI-1.5-Apex.png',
    ollamaTag: 'mDevsLabs/mAI-1.5-Apex',
  },
  {
    id: 'mai-1.5-opal',
    name: 'mAI-1.5-Opal',
    tagline: 'L\'équilibre parfait entre vitesse et intelligence élevée. Multimodal 27B avec vision, thinking & tools.',
    badge: '27B • Vision • Tools • 256K',
    parameters: '27B',
    vision: true,
    context: '256K',
    releaseDate: '28/08/2026',
    bannerImage: '/mai-1.5-opal/mAI-1.5-Opal.png',
    squareImage: '/mai-1.5-opal/mAI-1.5-Opal.png',
    ollamaTag: 'mDevsLabs/mAI-1.5-Opal',
  },
  // ─── Série mAI-1.2 (génération 1.2) ───────────────────────────────────
  {
    id: 'mai-1.2-light',
    name: 'mAI-1.2-Light',
    tagline: 'Assistant IA local ultra-rapide et multimodal. Légèreté maximale, vision intégrée et productivité au quotidien.',
    badge: '3B • Vision • 256K',
    parameters: '3B',
    vision: true,
    context: '256K',
    releaseDate: '22/07/2026',
    bannerImage: '/mai-1.2-light/mai-1.2-light.png',
    squareImage: '/mai-1.2-light/mai-1.2-light.png',
    ollamaTag: 'mDevsLabs/mAI-1.2-Light',
  },
  {
    id: 'mai-1.2-apex',
    name: 'mAI-1.2-Apex',
    tagline: 'Le top tier de la famille mAI. Performances maximales, vision multimodale et raisonnement avancé.',
    badge: '9B • Vision • 256K',
    parameters: '9B',
    vision: true,
    context: '256K',
    releaseDate: '22/07/2026',
    bannerImage: '/mai-1.2-apex/mai-1.2-apex.png',
    squareImage: '/mai-1.2-apex/mai-1.2-apex.png',
    ollamaTag: 'mDevsLabs/mAI-1.2-Apex',
  },
  {
    id: 'mai-1.2-opal',
    name: 'mAI-1.2-Opal',
    tagline: 'Le sweet spot parfait entre rapidité et intelligence. Multimodal, équilibré et fluide pour toutes vos tâches.',
    badge: '33B • 256K',
    parameters: '33B',
    vision: false,
    context: '256K',
    releaseDate: '22/07/2026',
    bannerImage: '/mai-1.2-opal/mai-1.2-opal.png',
    squareImage: '/mai-1.2-opal/mai-1.2-opal.png',
    ollamaTag: 'mDevsLabs/mAI-1.2-Opal',
  },
  // ─── Série mAI-1 (première génération) ────────────────────────────────────
  {
    id: 'mai-1',
    name: 'mAI-1',
    tagline: 'Assistant IA local multimodal puissant de 12B paramètres pour le raisonnement, le code et l\'analyse d\'images.',
    badge: '12B • Multimodal • 256K',
    parameters: '12B',
    vision: true,
    context: '256K',
    releaseDate: '11/07/2026',
    bannerImage: '/mai-1/mai-1.png',
    squareImage: '/mai-1/mai-1-carre.png',
    ollamaTag: 'mDevsLabs/mAI-1',
  },
  {
    id: 'mai-1-light',
    name: 'mAI-1-Light',
    tagline: 'Assistant IA local ultraléger et rapide de 3B paramètres, optimisé pour les machines modestes.',
    badge: '3B • Ultra Rapide • 128K',
    parameters: '3B',
    vision: false,
    context: '128K',
    releaseDate: '11/07/2026',
    bannerImage: '/mai-1-light/mai-1-light.png',
    squareImage: '/mai-1-light/mai-1-light-carre.png',
    ollamaTag: 'mDevsLabs/mAI-1-Light',
  },
];
