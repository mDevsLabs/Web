// Catalogues statiques utilisés par les sources amont de l'index de recherche.
export type UpstreamModel = {
  description?: string;
  id: string;
  name?: string;
  owned_by?: string;
  provider?: string;
};

export const STATIC_IMAGE_MODELS: UpstreamModel[] = [
  {
    description: "Modèle ultra-rapide par Black Forest Labs",
    id: "black-forest-labs/flux-1-schnell",
    name: "FLUX.1 Schnell",
    provider: "Black Forest Labs",
  },
  {
    description: "Modèle phare de synthèse photoréaliste par Black Forest Labs",
    id: "black-forest-labs/flux-1-dev",
    name: "FLUX.1 Dev",
    provider: "Black Forest Labs",
  },
  {
    description: "Modèle de génération d'images et design par Recraft",
    id: "recraft-v3",
    name: "Recraft V3",
    provider: "Recraft",
  },
  {
    description: "Modèle DALL-E 3 par OpenAI",
    id: "dall-e-3",
    name: "DALL-E 3",
    provider: "OpenAI",
  },
];

export const STATIC_AUDIO_MODELS: UpstreamModel[] = [
  {
    description: "Modèle de synthèse vocale (TTS) par Deepgram",
    id: "deepgram/flux-tts:free",
    name: "Deepgram Flux TTS",
    provider: "Deepgram",
  },
  {
    description: "Modèle de synthèse vocale OpenAI",
    id: "openai/tts-1",
    name: "OpenAI TTS-1",
    provider: "OpenAI",
  },
  {
    description: "Modèle de synthèse vocale haute définition OpenAI",
    id: "openai/tts-1-hd",
    name: "OpenAI TTS-1 HD",
    provider: "OpenAI",
  },
];

export const CODER_STATIC_ENTRIES = [
  {
    description:
      "Espace de travail desktop agent-first avec éditeur Monaco, terminaux PTY natifs et Git intégré.",
    href: "/coder",
    id: "coder-home",
    meta: "Espace de travail",
    title: "mAI Coder (IDE Autonome)",
  },
  {
    description:
      "Éditeur de code intégré Monaco avec coloration syntaxique et intelligence de code.",
    href: "/coder",
    id: "coder-monaco",
    meta: "Éditeur",
    title: "Éditeur Monaco & Navigation de fichiers",
  },
  {
    description:
      "Agents autonomes mAI Coder pour le refactoring, les tests et l'assistance de code.",
    href: "/coder",
    id: "coder-agent",
    meta: "Agent Coder",
    title: "Agent Coder & Mode Pair Programming",
  },
  {
    description:
      "Téléchargement de l'application desktop mAI Coder pour macOS, Linux et Windows.",
    href: "/site/projects/coder",
    id: "coder-download",
    meta: "Téléchargement",
    title: "Télécharger l'IDE Coder",
  },
];

/**
 * Coder : projets et environnement de développement.
 */

export const CLI_STATIC_ENTRIES = [
  {
    description:
      "Outil CLI pour développeurs : analyse de code, scripts automatisés et pipelines CI/CD.",
    href: "/site/projects/mai-cli",
    id: "cli-intro",
    meta: "Outil Terminal",
    title: "mAI CLI",
  },
  {
    description:
      "Installation via curl -fsSL https://raw.githubusercontent.com/mDevsLabs/mAI-CLI/main/scripts/install-remote.sh | bash",
    href: "/site/projects/mai-cli",
    id: "cli-install-curl",
    meta: "Installation",
    title: "Installation mAI CLI (Bash / Linux / macOS)",
  },
  {
    description:
      "Installation sur Windows via PowerShell : irm https://raw.githubusercontent.com/mDevsLabs/mAI-CLI/main/scripts/install-remote.ps1 | iex",
    href: "/site/projects/mai-cli",
    id: "cli-install-ps",
    meta: "Installation Windows",
    title: "Installation mAI CLI (PowerShell)",
  },
  {
    description:
      "Configuration de la clé API MAI_API_KEY et des variables d'environnement dans le terminal.",
    href: "/site/support?q=cli",
    id: "cli-env",
    meta: "Configuration",
    title: "Variables d'environnement et Clé API CLI",
  },
];

/**
 * mAI CLI : documentation des commandes terminal et scripts.
 */

export const QUIZZLY_STATIC_ENTRIES = [
  {
    description:
      "Révisez le collège et le lycée, un quiz à la fois. Parcours personnalisé par niveau.",
    href: "/quizzly",
    id: "quizzly-parcours",
    meta: "Parcours Quizzly",
    title: "Quizzly — Parcours et Révisions",
  },
  {
    description:
      "Fiches de synthèse, résumés de leçons et repères essentiels par matière.",
    href: "/quizzly/synthese",
    id: "quizzly-synthese",
    meta: "Fiches & Synthèse",
    title: "Quizzly — Fiches de Révision et Synthèses",
  },
  {
    description:
      "Votre tuteur personnel d'intelligence artificielle : posez vos questions et analysez vos erreurs.",
    href: "/quizzly/coach",
    id: "quizzly-coach",
    meta: "Coach Personnel IA",
    title: "Quizzly — Coach IA",
  },
  {
    description:
      "Ligues hebdomadaires (Bronze à Champion) et classement compétitif des élèves.",
    href: "/quizzly/ligues",
    id: "quizzly-ligues",
    meta: "Ligues & Classement",
    title: "Quizzly — Ligues",
  },
  {
    description:
      "Quêtes quotidiennes et hebdomadaires pour accumuler des points d'XP et des gemmes.",
    href: "/quizzly/quetes",
    id: "quizzly-quetes",
    meta: "Défis & Quêtes",
    title: "Quizzly — Quêtes",
  },
  {
    description:
      "Boutique d'XP, gel de streak, boosters x2 d'apprentissage et cadres de personnalisation.",
    href: "/quizzly/boutique",
    id: "quizzly-boutique",
    meta: "Boutique d'XP",
    title: "Quizzly — Boutique",
  },
  {
    description:
      "Statistiques d'apprentissage, suivi de série de révision (streak) et profil public.",
    href: "/quizzly/profil",
    id: "quizzly-profil",
    meta: "Profil & Statistiques",
    title: "Quizzly — Profil",
  },
  {
    description:
      "Suivez vos camarades, comparez vos séries et partagez vos réussites scolaires.",
    href: "/quizzly/amis",
    id: "quizzly-amis",
    meta: "Amis & Social",
    title: "Quizzly — Amis",
  },
  {
    description:
      "Quiz, cours et exercices de mathématiques : calcul, algèbre, géométrie, probabilités et fonctions.",
    href: "/quizzly",
    id: "quizzly-maths",
    meta: "Matière · Mathématiques",
    title: "Mathématiques — Quizzly",
  },
  {
    description:
      "Grammaire, conjugaison, vocabulaire, analyse de texte et littérature française.",
    href: "/quizzly",
    id: "quizzly-francais",
    meta: "Matière · Français",
    title: "Français — Quizzly",
  },
  {
    description:
      "Grandes périodes historiques, géographie des territoires et enseignement moral et civique (EMC).",
    href: "/quizzly",
    id: "quizzly-histoire",
    meta: "Matière · Histoire-Géo",
    title: "Histoire-Géographie & EMC — Quizzly",
  },
  {
    description:
      "Matière, mouvements, énergie, électricité, réactions chimiques et lois de la physique.",
    href: "/quizzly",
    id: "quizzly-physique",
    meta: "Matière · Physique-Chimie",
    title: "Physique-Chimie — Quizzly",
  },
  {
    description:
      "Le vivant, la Terre, le système solaire, la génétique et le corps humain.",
    href: "/quizzly",
    id: "quizzly-svt",
    meta: "Matière · SVT",
    title: "Sciences de la Vie et de la Terre (SVT) — Quizzly",
  },
  {
    description:
      "Vocabulaire anglais, verbes irréguliers, compréhension écrite et structures grammaticales.",
    href: "/quizzly",
    id: "quizzly-anglais",
    meta: "Matière · Anglais",
    title: "Anglais — Quizzly",
  },
  {
    description:
      "Conjugaison, vocabulaire espagnol, culture et expression hispanophone.",
    href: "/quizzly",
    id: "quizzly-espagnol",
    meta: "Matière · Espagnol",
    title: "Espagnol — Quizzly",
  },
  {
    description:
      "Notions du baccalauréat : la liberté, la justice, la raison, l'art, le devoir et la vérité.",
    href: "/quizzly",
    id: "quizzly-philosophie",
    meta: "Matière · Philosophie",
    title: "Philosophie — Quizzly",
  },
  {
    description:
      "Économie, sociologie, organisation des marchés, politiques économiques et stratification sociale.",
    href: "/quizzly",
    id: "quizzly-ses",
    meta: "Matière · SES",
    title: "Sciences Économiques et Sociales (SES) — Quizzly",
  },
];

export const BLACKLINE_STATIC_ENTRIES = [
  {
    description:
      "FPS tactique 3D solo contre des bots dans l'hôte mAI. 4 arènes, 8 armes, progression locale.",
    href: "/blackline",
    id: "blackline-game",
    meta: "Jeu 3D Tactique",
    title: "Blackline — Jeu FPS 3D",
  },
  {
    description:
      "Arène industrielle de conteneurs avec lignes de tir moyennes et longues distances.",
    href: "/blackline",
    id: "blackline-arena-cargo",
    meta: "Arène Blackline",
    title: "Arène Cargo Yard — Blackline",
  },
  {
    description:
      "Hangar aéronautique pour affrontements rapprochés et escarmouches verticales.",
    href: "/blackline",
    id: "blackline-arena-hangar",
    meta: "Arène Blackline",
    title: "Arène Hangar Bravo — Blackline",
  },
  {
    description:
      "Complexe de recherche futuriste néon et couloirs tactiques étroits.",
    href: "/blackline",
    id: "blackline-arena-cyber",
    meta: "Arène Blackline",
    title: "Arène Station Cyber — Blackline",
  },
  {
    description:
      "Fortification souterraine sombre favorisant les réflexes et les tirs réflexes.",
    href: "/blackline",
    id: "blackline-arena-bunker",
    meta: "Arène Blackline",
    title: "Arène Néo-Bunker — Blackline",
  },
  {
    description:
      "Sensibilité de la souris, réticule, audio, qualité graphique WebGL et champ de vision.",
    href: "/blackline",
    id: "blackline-settings",
    meta: "Réglages & Options",
    title: "Options & Commandes — Blackline",
  },
];
